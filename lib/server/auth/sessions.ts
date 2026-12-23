import { randomToken, sha256 } from "../crypto"
import { db } from "../db/prisma"
import { dbNow, type Tx } from "../db/transaction"

// Server sessions and restricted challenges (MINGROVE section 4; D-05, D-06).

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export const SESSION_POLICY = {
    member: { idleMs: 7 * DAY, absoluteMs: 30 * DAY, cap: 5 },
    privileged: { idleMs: 30 * MINUTE, absoluteMs: 8 * HOUR, cap: 2 },
    freshMs: 5 * MINUTE,
    refreshIntervalMs: 5 * MINUTE
} as const

export const CHALLENGE_TTL_MS = {
    LOGIN_MFA: 5 * MINUTE,
    REAUTH: 5 * MINUTE,
    EMAIL_PENDING: 10 * MINUTE,
    ENROLL_MFA: 10 * MINUTE,
    PRIVACY_ACCESS: 10 * MINUTE,
    REACTIVATE: 10 * MINUTE,
    CANCEL_DELETION: 10 * MINUTE
} as const

export type ChallengePurpose = keyof typeof CHALLENGE_TTL_MS
export type Role = "MEMBER" | "MODERATOR" | "ADMIN"

export function policyFor(role: string) {
    return role === "MODERATOR" || role === "ADMIN" ? SESSION_POLICY.privileged : SESSION_POLICY.member
}

export function deviceLabelFrom(userAgent: string | undefined): string | null {
    if (!userAgent) return null
    const browser = /Edg\//.test(userAgent) ? "Edge" : /Firefox\//.test(userAgent) ? "Firefox"
        : /Chrome\//.test(userAgent) ? "Chrome" : /Safari\//.test(userAgent) ? "Safari" : "Browser"
    const os = /iPhone|iPad/.test(userAgent) ? "iOS" : /Android/.test(userAgent) ? "Android"
        : /Mac OS X/.test(userAgent) ? "macOS" : /Windows/.test(userAgent) ? "Windows" : /Linux/.test(userAgent) ? "Linux" : "device"
    return `${browser} on ${os}`
}

export interface NewSession {
    token: string
    id: string
    authenticatedAt: Date
    expiresAt: Date
    absoluteExpiresAt: Date
}

// Creates a member session inside the caller's transaction (the account row is
// already locked). Enforces the session cap by revoking the oldest sessions.
export async function createSession(tx: Tx, user: { id: number; role: string; authVersion: number },
    options: { authenticatedAt?: Date; deviceLabel?: string | null } = {}): Promise<NewSession> {
    const now = await dbNow(tx)
    const policy = policyFor(user.role)
    const active = await tx.session.findMany({
        where: { userId: user.id, revokedAt: null, idleExpiresAt: { gt: now }, absoluteExpiresAt: { gt: now } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true }
    })
    const excess = active.length - (policy.cap - 1)
    if (excess > 0) {
        await tx.session.updateMany({ where: { id: { in: active.slice(0, excess).map(s => s.id) } }, data: { revokedAt: now } })
    }
    const authenticatedAt = options.authenticatedAt && options.authenticatedAt <= now ? options.authenticatedAt : now
    const absoluteExpiresAt = new Date(authenticatedAt.getTime() + policy.absoluteMs)
    const idleExpiresAt = new Date(Math.min(now.getTime() + policy.idleMs, absoluteExpiresAt.getTime()))
    const token = randomToken()
    const session = await tx.session.create({
        data: {
            userId: user.id,
            tokenDigest: sha256(token),
            authVersion: user.authVersion,
            // Prisma fills @default(now()) on the client; session times all come
            // from the one database instant (D-06), so createdAt does too.
            createdAt: now,
            authenticatedAt,
            lastSeenAt: now,
            idleExpiresAt,
            absoluteExpiresAt,
            deviceLabel: options.deviceLabel ?? null
        },
        select: { id: true }
    })
    return { token, id: session.id, authenticatedAt, expiresAt: idleExpiresAt, absoluteExpiresAt }
}

export async function revokeUserSessions(tx: Tx, userId: number, options: { exceptSessionId?: string } = {}): Promise<number> {
    const now = await dbNow(tx)
    const result = await tx.session.updateMany({
        where: { userId, revokedAt: null, ...(options.exceptSessionId ? { id: { not: options.exceptSessionId } } : {}) },
        data: { revokedAt: now }
    })
    return result.count
}

export async function consumeUserChallenges(tx: Tx, userId: number, options: { exceptChallengeId?: string } = {}) {
    const now = await dbNow(tx)
    await tx.authChallenge.updateMany({
        where: { userId, consumedAt: null, ...(options.exceptChallengeId ? { id: { not: options.exceptChallengeId } } : {}) },
        data: { consumedAt: now }
    })
}

export interface NewChallenge {
    token: string
    id: string
    expiresAt: Date
}

export async function createChallenge(tx: Tx, user: { id: number; authVersion: number }, purpose: ChallengePurpose,
    options: { linkedSessionId?: string | null; factorVerified?: boolean } = {}): Promise<NewChallenge> {
    const now = await dbNow(tx)
    // One live challenge per account: a new one replaces the previous.
    await tx.authChallenge.updateMany({ where: { userId: user.id, consumedAt: null }, data: { consumedAt: now } })
    const token = randomToken()
    const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS[purpose])
    const challenge = await tx.authChallenge.create({
        data: {
            userId: user.id,
            linkedSessionId: options.linkedSessionId ?? null,
            tokenDigest: sha256(token),
            purpose,
            authVersion: user.authVersion,
            factorVerifiedAt: options.factorVerified ? now : null,
            createdAt: now,
            expiresAt
        },
        select: { id: true }
    })
    return { token, id: challenge.id, expiresAt }
}

export interface SessionRecord {
    id: string
    userId: number
    authVersion: number
    authenticatedAt: Date
    lastSeenAt: Date
    idleExpiresAt: Date
    absoluteExpiresAt: Date
    user: {
        id: number
        identityKey: string
        username: string
        displayName: string
        email: string
        role: Role
        lifecycle: string
        moderation: string
        emailVerifiedAt: Date | null
        authVersion: number
    }
}

export type SessionLookup =
    | { status: "valid"; session: SessionRecord; expiresAt: Date; now: Date }
    | { status: "restricted"; session: SessionRecord; now: Date }
    | { status: "expired" }

const USER_SELECT = {
    id: true, identityKey: true, username: true, displayName: true, email: true, role: true,
    lifecycle: true, moderation: true, emailVerifiedAt: true, authVersion: true
} as const

export async function lookupSession(rawToken: string): Promise<SessionLookup> {
    if (!rawToken || rawToken.length > 100) return { status: "expired" }
    const record = await db().session.findUnique({
        where: { tokenDigest: sha256(rawToken) },
        select: {
            id: true, userId: true, authVersion: true, authenticatedAt: true, lastSeenAt: true,
            idleExpiresAt: true, absoluteExpiresAt: true, revokedAt: true, user: { select: USER_SELECT }
        }
    })
    if (!record || record.revokedAt) return { status: "expired" }
    const nowRows = await db().$queryRaw<{ now: Date }[]>`SELECT now() AS now`
    const now = nowRows[0].now
    if (record.idleExpiresAt <= now || record.absoluteExpiresAt <= now) return { status: "expired" }
    if (record.authVersion !== record.user.authVersion) return { status: "expired" }
    const session = record as unknown as SessionRecord
    const user = record.user
    if (user.lifecycle !== "ACTIVE" || user.moderation !== "CLEAR" || !user.emailVerifiedAt) {
        return { status: "restricted", session, now }
    }
    let idleExpiresAt = record.idleExpiresAt
    // Bounded idle refresh: at most once per interval, within the absolute expiry.
    if (now.getTime() - record.lastSeenAt.getTime() >= SESSION_POLICY.refreshIntervalMs) {
        const policy = policyFor(user.role)
        const next = new Date(Math.min(now.getTime() + policy.idleMs, record.absoluteExpiresAt.getTime()))
        const updated = await db().session.updateMany({
            where: { id: record.id, revokedAt: null, lastSeenAt: record.lastSeenAt },
            data: { lastSeenAt: now, idleExpiresAt: next }
        })
        if (updated.count === 1) idleExpiresAt = next
    }
    return { status: "valid", session, expiresAt: idleExpiresAt < record.absoluteExpiresAt ? idleExpiresAt : record.absoluteExpiresAt, now }
}

export interface ChallengeRecord {
    id: string
    userId: number
    linkedSessionId: string | null
    purpose: ChallengePurpose
    authVersion: number
    failedAttempts: number
    factorVerifiedAt: Date | null
    expiresAt: Date
    user: SessionRecord["user"]
}

export type ChallengeLookup = { status: "valid"; challenge: ChallengeRecord; now: Date } | { status: "expired" }

export async function lookupChallenge(rawToken: string): Promise<ChallengeLookup> {
    if (!rawToken || rawToken.length > 100) return { status: "expired" }
    const record = await db().authChallenge.findUnique({
        where: { tokenDigest: sha256(rawToken) },
        select: {
            id: true, userId: true, linkedSessionId: true, purpose: true, authVersion: true, failedAttempts: true,
            factorVerifiedAt: true, expiresAt: true, consumedAt: true, user: { select: USER_SELECT }
        }
    })
    if (!record || record.consumedAt) return { status: "expired" }
    const nowRows = await db().$queryRaw<{ now: Date }[]>`SELECT now() AS now`
    const now = nowRows[0].now
    if (record.expiresAt <= now) return { status: "expired" }
    if (record.authVersion !== record.user.authVersion) return { status: "expired" }
    return { status: "valid", challenge: record as unknown as ChallengeRecord, now }
}
