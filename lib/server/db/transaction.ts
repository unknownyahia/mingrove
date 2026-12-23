import { setTimeout as pause } from "node:timers/promises"
import { Prisma } from "../../../generated/prisma/client"
import { db } from "./prisma"

// The transaction and concurrency contract (MINGROVE section 6, D-01), ported
// from design/validation/scripts/lib/tx.mjs.
//
// 1. READ COMMITTED for every transaction.
// 2. Locks in their own statements, before any dependent check, in one global
//    order: member rows (ascending id), member-pair advisory locks, then
//    resource rows (post, then comment, then others). Never lock a member row
//    after a resource row. Re-read every state the decision depends on.
// 3. Interactions take FOR SHARE on members; lifecycle, moderation, role,
//    credential and profile changes take FOR UPDATE.
// 4. lock_timeout 2 s and statement_timeout 5 s; 40P01 and 55P03 are retried,
//    three attempts in total. Exhausted retries become CONFLICT in the mapper.
// 5. No external work inside: email, storage and other side effects are
//    queued as MaintenanceJob rows.

export type Tx = Prisma.TransactionClient

export const RETRYABLE_PG_CODES = new Set(["40P01", "55P03"])

export interface TransactionOptions {
    lockTimeoutMs?: number
    statementTimeoutMs?: number
    attempts?: number
    timeoutMs?: number
    onRetry?: (error: unknown, attempt: number) => void
}

// The PostgreSQL SQLSTATE behind an error from the driver adapter, Prisma or pg.
export function pgErrorCode(error: unknown): string | null {
    const seen = new Set<unknown>()
    let current: unknown = error
    while (current && typeof current === "object" && !seen.has(current)) {
        seen.add(current)
        const record = current as Record<string, unknown>
        for (const candidate of [record.code, record.originalCode]) {
            if (typeof candidate === "string" && /^[0-9A-Z]{5}$/.test(candidate) && !candidate.startsWith("P")) return candidate
        }
        const meta = record.meta as Record<string, unknown> | undefined
        if (meta) {
            if (typeof meta.code === "string" && /^[0-9A-Z]{5}$/.test(meta.code)) return meta.code
            const adapterError = meta.driverAdapterError as Record<string, unknown> | undefined
            const cause = adapterError?.cause as Record<string, unknown> | undefined
            if (cause && typeof cause.originalCode === "string") return cause.originalCode
            if (cause && typeof cause.code === "string" && /^[0-9A-Z]{5}$/.test(cause.code)) return cause.code
        }
        if (typeof record.message === "string") {
            const match = /(?:Code: `|SQLSTATE[ :]*)([0-9A-Z]{5})/.exec(record.message)
            if (match) return match[1]
            if (/deadlock detected/i.test(record.message)) return "40P01"
            if (/lock timeout/i.test(record.message)) return "55P03"
        }
        current = record.cause
    }
    return null
}

export function isRetryableDatabaseError(error: unknown): boolean {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return true
    const code = pgErrorCode(error)
    return code !== null && RETRYABLE_PG_CODES.has(code)
}

export class RetriesExhaustedError extends Error {
    constructor(cause: unknown) {
        super("Transaction retries exhausted", { cause })
        this.name = "RetriesExhaustedError"
    }
}

export async function withTransaction<T>(work: (tx: Tx) => Promise<T>, options: TransactionOptions = {}): Promise<T> {
    const { lockTimeoutMs = 2000, statementTimeoutMs = 5000, attempts = 3, timeoutMs = 10_000 } = options
    for (let attempt = 1; ; attempt++) {
        try {
            return await db().$transaction(async tx => {
                await tx.$executeRaw`SELECT set_config('lock_timeout', ${`${lockTimeoutMs}ms`}, true), set_config('statement_timeout', ${`${statementTimeoutMs}ms`}, true)`
                return work(tx)
            }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 2000, timeout: timeoutMs })
        } catch (error) {
            if (!isRetryableDatabaseError(error)) throw error
            if (attempt >= attempts) throw new RetriesExhaustedError(error)
            options.onRetry?.(error, attempt)
            await pause(20 * attempt + Math.floor(Math.random() * 20))
        }
    }
}

// The database clock (D-06): one instant per transaction for session times.
export async function dbNow(tx: Tx): Promise<Date> {
    const rows = await tx.$queryRaw<{ now: Date }[]>`SELECT now() AS now`
    return rows[0].now
}

function sortedIds(ids: number[]): number[] {
    return [...new Set(ids.map(Number))].sort((x, y) => x - y)
}

export interface LockedMember {
    id: number
    identityKey: string
    lifecycle: string
    moderation: string
    role: string
    emailVerifiedAt: Date | null
    authVersion: number
    updatedAt: Date
}

const MEMBER_COLUMNS = Prisma.sql`id, "identityKey"::text AS "identityKey", lifecycle::text AS lifecycle, moderation::text AS moderation, role::text AS role, "emailVerifiedAt", "authVersion", "updatedAt"`

// Shared locks on the members an interaction involves (actor, target, author).
export async function shareMembers(tx: Tx, ids: number[]): Promise<Map<number, LockedMember>> {
    const rows = await tx.$queryRaw<LockedMember[]>`SELECT ${MEMBER_COLUMNS} FROM "User" WHERE id = ANY(${sortedIds(ids)}::int[]) ORDER BY id FOR SHARE`
    return new Map(rows.map(row => [row.id, row]))
}

// Exclusive locks for lifecycle, moderation, role, credential and profile changes.
export async function lockMembers(tx: Tx, ids: number[]): Promise<Map<number, LockedMember>> {
    const rows = await tx.$queryRaw<LockedMember[]>`SELECT ${MEMBER_COLUMNS} FROM "User" WHERE id = ANY(${sortedIds(ids)}::int[]) ORDER BY id FOR UPDATE`
    return new Map(rows.map(row => [row.id, row]))
}

// Exclusive transaction-scoped lock on an unordered member pair (two-key space).
export async function lockPair(tx: Tx, x: number, y: number): Promise<void> {
    const [low, high] = sortedIds([x, y])
    if (low === undefined || high === undefined || low === high) return
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${low}::int, ${high}::int)`
}

// Named singletons use the one-key advisory space (D-01).
export const ADVISORY = {
    privacyJournalShipper: 7_302_190_001n,
    statisticsRefresh: 7_302_190_002n,
    lifecycleSweep: 7_302_190_003n,
    retentionSweep: 7_302_190_004n,
    lastAdministrator: 7_302_190_005n,
    quotaWindow: 7_302_190_006n
} as const

export async function tryAdvisoryXactLock(tx: Tx, key: bigint): Promise<boolean> {
    const rows = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(${key}::bigint) AS ok`
    return rows[0]?.ok === true
}

export async function advisoryXactLock(tx: Tx, key: bigint): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${key}::bigint)`
}

export interface LockedPost {
    id: number
    resourceKey: string
    authorId: number
    moderation: string
    imageAssetId: string | null
}

export async function sharePost(tx: Tx, postId: number): Promise<LockedPost | null> {
    const rows = await tx.$queryRaw<LockedPost[]>`SELECT id, "resourceKey"::text AS "resourceKey", "authorId", moderation::text AS moderation, "imageAssetId"::text AS "imageAssetId" FROM "Post" WHERE id = ${postId} FOR SHARE`
    return rows[0] ?? null
}

export async function lockPost(tx: Tx, postId: number): Promise<LockedPost | null> {
    const rows = await tx.$queryRaw<LockedPost[]>`SELECT id, "resourceKey"::text AS "resourceKey", "authorId", moderation::text AS moderation, "imageAssetId"::text AS "imageAssetId" FROM "Post" WHERE id = ${postId} FOR UPDATE`
    return rows[0] ?? null
}

export interface LockedComment {
    id: number
    resourceKey: string
    postId: number
    authorId: number
    moderation: string
}

export async function lockComment(tx: Tx, commentId: number): Promise<LockedComment | null> {
    const rows = await tx.$queryRaw<LockedComment[]>`SELECT id, "resourceKey"::text AS "resourceKey", "postId", "authorId", moderation::text AS moderation FROM "Comment" WHERE id = ${commentId} FOR UPDATE`
    return rows[0] ?? null
}

export function isEligibleMember(member: Pick<LockedMember, "lifecycle" | "moderation" | "emailVerifiedAt"> | undefined | null): boolean {
    return Boolean(member) && member!.lifecycle === "ACTIVE" && member!.moderation === "CLEAR" && member!.emailVerifiedAt !== null
}
