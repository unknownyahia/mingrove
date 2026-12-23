import { getConfig } from "./config"
import { hmac } from "./crypto"
import { db } from "./db/prisma"
import { AppError } from "./errors"

// Fixed-window counters in PostgreSQL (MINGROVE section 6.7). The subject is an
// HMAC of the account, member, email or client IP, so raw identifiers are not
// stored. Counters commit on their own, outside any business transaction.

export type RateScope =
    | "auth.password.account" | "auth.password.ip" | "auth.factor.account" | "auth.register.ip"
    | "auth.email.identity" | "auth.email.ip" | "auth.token.ip" | "auth.mfa-lost.account"
    | "post.create.member" | "comment.create.member" | "social.toggle.member" | "upload.member"
    | "report.member" | "search.member" | "read.member" | "export.member" | "admin.search.member"
    | "admin.invite.member"

interface ScopeRule {
    limit: number
    windowMs: number
    subject: "account" | "ip" | "member" | "email"
    // "failures" scopes count only failed attempts and are checked before the
    // expensive work; "requests" scopes count every admitted request.
    counts: "requests" | "failures"
}

const MIN = 60_000
const HOUR = 60 * MIN
export const RATE_RULES: Record<RateScope, ScopeRule> = {
    "auth.password.account": { limit: 5, windowMs: 15 * MIN, subject: "account", counts: "failures" },
    "auth.password.ip": { limit: 30, windowMs: 15 * MIN, subject: "ip", counts: "failures" },
    "auth.factor.account": { limit: 10, windowMs: 15 * MIN, subject: "account", counts: "failures" },
    "auth.register.ip": { limit: 10, windowMs: HOUR, subject: "ip", counts: "requests" },
    "auth.email.identity": { limit: 5, windowMs: HOUR, subject: "email", counts: "requests" },
    "auth.email.ip": { limit: 20, windowMs: HOUR, subject: "ip", counts: "requests" },
    "auth.token.ip": { limit: 30, windowMs: 15 * MIN, subject: "ip", counts: "requests" },
    "auth.mfa-lost.account": { limit: 3, windowMs: 24 * HOUR, subject: "account", counts: "requests" },
    "post.create.member": { limit: 20, windowMs: HOUR, subject: "member", counts: "requests" },
    "comment.create.member": { limit: 60, windowMs: HOUR, subject: "member", counts: "requests" },
    "social.toggle.member": { limit: 120, windowMs: MIN, subject: "member", counts: "requests" },
    "upload.member": { limit: 10, windowMs: 10 * MIN, subject: "member", counts: "requests" },
    "report.member": { limit: 20, windowMs: HOUR, subject: "member", counts: "requests" },
    "search.member": { limit: 60, windowMs: MIN, subject: "member", counts: "requests" },
    "read.member": { limit: 600, windowMs: MIN, subject: "member", counts: "requests" },
    "export.member": { limit: 3, windowMs: 24 * HOUR, subject: "member", counts: "requests" },
    "admin.search.member": { limit: 60, windowMs: HOUR, subject: "member", counts: "requests" },
    "admin.invite.member": { limit: 20, windowMs: 7 * 24 * HOUR, subject: "member", counts: "requests" }
}

export function isRateScope(value: string): value is RateScope {
    return value in RATE_RULES
}

function overrideLimit(scope: RateScope): number {
    // Configuration override, e.g. RATE_LIMIT_POST_CREATE_MEMBER=5 (0 pauses the scope).
    const name = `RATE_LIMIT_${scope.replace(/[.-]/g, "_").toUpperCase()}`
    const value = process.env[name]
    if (value !== undefined && /^\d+$/.test(value)) return Number(value)
    return RATE_RULES[scope].limit
}

function windowOf(scope: RateScope, now: number) {
    const { windowMs } = RATE_RULES[scope]
    const start = Math.floor(now / windowMs) * windowMs
    return { windowStart: new Date(start), expiresAt: new Date(start + windowMs) }
}

function subjectHash(scope: RateScope, subject: string): Buffer {
    return hmac(getConfig().RATE_HMAC_KEY, `${scope}\u0000${subject}`)
}

function retryAfter(expiresAt: Date, now: number): number {
    return Math.max(1, Math.ceil((expiresAt.getTime() - now) / 1000))
}

// Count one request; throws RATE_LIMITED once the window's limit is reached.
export async function admit(scope: RateScope, subject: string): Promise<void> {
    const now = Date.now()
    const limit = overrideLimit(scope)
    const { windowStart, expiresAt } = windowOf(scope, now)
    if (limit <= 0) throw new AppError("RATE_LIMITED", { retryAfterSeconds: retryAfter(expiresAt, now) })
    const rows = await db().$queryRaw<{ count: number }[]>`
        INSERT INTO "RateLimit" (scope, "subjectHash", "windowStart", "expiresAt", count)
        VALUES (${scope}, ${subjectHash(scope, subject)}, ${windowStart}, ${expiresAt}, 1)
        ON CONFLICT (scope, "subjectHash", "windowStart") DO UPDATE
        SET count = "RateLimit".count + 1
        WHERE "RateLimit".count < ${limit}
        RETURNING count`
    if (rows.length === 0) throw new AppError("RATE_LIMITED", { retryAfterSeconds: retryAfter(expiresAt, now) })
}

export async function currentCount(scope: RateScope, subject: string): Promise<number> {
    const { windowStart } = windowOf(scope, Date.now())
    const rows = await db().$queryRaw<{ count: number }[]>`
        SELECT count FROM "RateLimit" WHERE scope = ${scope} AND "subjectHash" = ${subjectHash(scope, subject)} AND "windowStart" = ${windowStart}`
    return rows[0]?.count ?? 0
}

// For failure-counting scopes: refuse before doing the work when the limit is reached.
export async function assertNotBlocked(scope: RateScope, subject: string): Promise<number> {
    const now = Date.now()
    const count = await currentCount(scope, subject)
    if (count >= overrideLimit(scope)) {
        throw new AppError("RATE_LIMITED", { retryAfterSeconds: retryAfter(windowOf(scope, now).expiresAt, now) })
    }
    return count
}

export async function recordFailure(scope: RateScope, subject: string): Promise<number> {
    const now = Date.now()
    const { windowStart, expiresAt } = windowOf(scope, now)
    const rows = await db().$queryRaw<{ count: number }[]>`
        INSERT INTO "RateLimit" (scope, "subjectHash", "windowStart", "expiresAt", count)
        VALUES (${scope}, ${subjectHash(scope, subject)}, ${windowStart}, ${expiresAt}, 1)
        ON CONFLICT (scope, "subjectHash", "windowStart") DO UPDATE SET count = "RateLimit".count + 1
        RETURNING count`
    return rows[0]?.count ?? 0
}

export async function purgeExpiredRateLimits(): Promise<number> {
    return db().$executeRaw`DELETE FROM "RateLimit" WHERE "expiresAt" < now() - interval '1 hour'`
}
