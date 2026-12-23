import { randomUUID } from "node:crypto"
import { db } from "./db/prisma"
import { dbNow, type Tx, withTransaction } from "./db/transaction"
import { AppError } from "./errors"

// Quota reservations (MINGROVE section 6.7; D-28): used only where the cost is
// known after external work: stored bytes for uploads and exports, and email
// deliveries. Buckets are locked in a consistent order; a failed reservation
// rolls back every bucket change; settlement and release happen exactly once.

export interface BucketSpec {
    scope: string
    subjectKey: string
    metric: string
    windowStart: Date
    windowEnd: Date | null
    limit: bigint
    units: bigint
    // Only this fraction of the limit is available to this request (the rest
    // is kept for essential account-security work).
    usableFraction?: number
}

const EPOCH = new Date(0)

export function utcDay(now: Date) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    return { start, end: new Date(start.getTime() + 86_400_000) }
}

export function utcMonth(now: Date) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
    return { start, end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)) }
}

export const BALANCE_WINDOW = { start: EPOCH, end: null }

export async function reserve(tx: Tx, buckets: BucketSpec[], options: { ttlMs?: number; operationKey?: string } = {}): Promise<string> {
    const now = await dbNow(tx)
    const ids: Array<{ id: string; spec: BucketSpec }> = []
    // Consistent lock order across transactions: buckets sorted by identity.
    const keyOf = (spec: BucketSpec) => `${spec.scope}\u0000${spec.subjectKey}\u0000${spec.metric}\u0000${spec.windowStart.toISOString()}`
    for (const spec of [...buckets].sort((a, b) => keyOf(a).localeCompare(keyOf(b)))) {
        const rows = await tx.$queryRaw<{ id: string }[]>`
            INSERT INTO "OperationalQuota" (scope, "subjectKey", metric, "windowStart", "windowEnd", "limitUnits", "updatedAt")
            VALUES (${spec.scope}, ${spec.subjectKey}, ${spec.metric}, ${spec.windowStart}, ${spec.windowEnd}, ${spec.limit}, now())
            ON CONFLICT (scope, "subjectKey", metric, "windowStart") DO UPDATE
            SET "limitUnits" = GREATEST(EXCLUDED."limitUnits", "OperationalQuota"."usedUnits" + "OperationalQuota"."reservedUnits")
            RETURNING id::text AS id`
        ids.push({ id: rows[0].id, spec })
    }
    for (const { id, spec } of ids) {
        const usable = spec.usableFraction !== undefined ? (spec.limit * BigInt(Math.round(spec.usableFraction * 1000))) / 1000n : spec.limit
        const updated = await tx.$queryRaw<{ id: string }[]>`
            UPDATE "OperationalQuota" SET "reservedUnits" = "reservedUnits" + ${spec.units}, "updatedAt" = now()
            WHERE id = ${id}::uuid AND "usedUnits" + "reservedUnits" + ${spec.units} <= ${usable}
            RETURNING id::text AS id`
        if (updated.length === 0) throw new AppError("QUOTA_EXCEEDED")
    }
    const reservation = await tx.quotaReservation.create({
        data: { operationKey: options.operationKey ?? randomUUID(), expiresAt: new Date(now.getTime() + (options.ttlMs ?? 15 * 60_000)) },
        select: { id: true }
    })
    await tx.quotaReservationItem.createMany({
        data: ids.map(({ id, spec }) => ({ reservationId: reservation.id, quotaId: id, reservedUnits: spec.units }))
    })
    return reservation.id
}

async function finish(tx: Tx, reservationId: string, actual: (reserved: bigint, quotaId: string) => bigint, state: "SETTLED" | "RELEASED"): Promise<boolean> {
    const rows = await tx.$queryRaw<{ state: string }[]>`SELECT state::text AS state FROM "QuotaReservation" WHERE id = ${reservationId}::uuid FOR UPDATE`
    if (!rows[0] || rows[0].state !== "RESERVED") return false
    const items = await tx.quotaReservationItem.findMany({ where: { reservationId }, orderBy: { quotaId: "asc" } })
    for (const item of items) {
        const used = state === "SETTLED" ? actual(item.reservedUnits, item.quotaId) : 0n
        await tx.$executeRaw`
            UPDATE "OperationalQuota" SET "reservedUnits" = GREATEST("reservedUnits" - ${item.reservedUnits}, 0),
                   "usedUnits" = "usedUnits" + ${used}, "updatedAt" = now()
            WHERE id = ${item.quotaId}::uuid`
        await tx.quotaReservationItem.update({
            where: { reservationId_quotaId: { reservationId, quotaId: item.quotaId } },
            data: { settledUnits: used }
        })
    }
    await tx.$executeRaw`UPDATE "QuotaReservation" SET state = ${state}::"ReservationState", "settledAt" = now() WHERE id = ${reservationId}::uuid`
    return true
}

// Moves reserved units into used (at most the reserved amount) once.
export function settle(tx: Tx, reservationId: string, actualUnits?: bigint | ((reserved: bigint, quotaId: string) => bigint)): Promise<boolean> {
    const pick = typeof actualUnits === "function" ? actualUnits
        : (reserved: bigint) => (actualUnits === undefined ? reserved : actualUnits < reserved ? actualUnits : reserved)
    return finish(tx, reservationId, pick, "SETTLED")
}

export function release(tx: Tx, reservationId: string): Promise<boolean> {
    return finish(tx, reservationId, () => 0n, "RELEASED")
}

// Gives back units that were used and later freed (deleted media, expired exports).
export async function credit(tx: Tx, bucket: Pick<BucketSpec, "scope" | "subjectKey" | "metric" | "windowStart">, units: bigint): Promise<void> {
    await tx.$executeRaw`
        UPDATE "OperationalQuota" SET "usedUnits" = GREATEST("usedUnits" - ${units}, 0), "updatedAt" = now()
        WHERE scope = ${bucket.scope} AND "subjectKey" = ${bucket.subjectKey} AND metric = ${bucket.metric} AND "windowStart" = ${bucket.windowStart}`
}

// Reservations whose holder vanished are released conservatively by the sweep.
export async function releaseExpiredReservations(): Promise<number> {
    const expired = await db().quotaReservation.findMany({ where: { state: "RESERVED", expiresAt: { lt: new Date() } }, select: { id: true }, take: 100 })
    let count = 0
    for (const { id } of expired) {
        if (await withTransaction(tx => release(tx, id))) count++
    }
    return count
}
