import { createHash } from "node:crypto"
import type { Bytes } from "./crypto"
import { db } from "./db/prisma"
import type { Tx } from "./db/transaction"
import { AppError } from "./errors"

// Idempotency receipts for the five create operations (D-20; MINGROVE section 5).
// The receipt is inserted in the same transaction as the created resource, so
// it exists exactly when the resource does. A retry with the same key and the
// same canonical input replays the committed result; different input conflicts.

export const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000

export interface IdempotencyContext {
    userId: number
    route: string
    key: string
    digest: Bytes
}

export class ReceiptRaceError extends Error {
    constructor() {
        super("A concurrent request with the same Idempotency-Key committed first.")
    }
}

function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical)
    if (value && typeof value === "object" && !(value instanceof Date) && !Buffer.isBuffer(value)) {
        return Object.fromEntries(Object.keys(value as object).sort().map(key => [key, canonical((value as Record<string, unknown>)[key])]))
    }
    return value
}

export function requestDigest(input: unknown): Bytes {
    return createHash("sha256").update(JSON.stringify(canonical(input ?? null))).digest()
}

export interface StoredReceipt {
    resourceRef: string | null
    httpStatus: number
}

export async function findReceipt(context: IdempotencyContext): Promise<StoredReceipt | null> {
    const receipt = await db().mutationReceipt.findUnique({
        where: { userId_route_key: { userId: context.userId, route: context.route, key: context.key } },
        select: { requestDigest: true, resourceRef: true, httpStatus: true, expiresAt: true }
    })
    if (!receipt || receipt.expiresAt.getTime() <= Date.now()) return null
    if (!Buffer.from(receipt.requestDigest).equals(context.digest)) throw new AppError("IDEMPOTENCY_CONFLICT")
    return { resourceRef: receipt.resourceRef, httpStatus: receipt.httpStatus }
}

// Inside the creating transaction. An expired receipt for the same key is
// replaced; a live one means a concurrent duplicate won the race.
export async function recordReceipt(tx: Tx, context: IdempotencyContext, resourceRef: string | null, httpStatus: number): Promise<void> {
    const rows = await tx.$queryRaw<{ key: string }[]>`
        INSERT INTO "MutationReceipt" ("userId", route, key, "requestDigest", "resourceRef", "httpStatus", "expiresAt")
        VALUES (${context.userId}, ${context.route}, ${context.key}::uuid, ${context.digest}, ${resourceRef}, ${httpStatus},
                now() + make_interval(secs => ${RECEIPT_TTL_MS / 1000}))
        ON CONFLICT ("userId", route, key) DO UPDATE
        SET "requestDigest" = EXCLUDED."requestDigest", "resourceRef" = EXCLUDED."resourceRef",
            "httpStatus" = EXCLUDED."httpStatus", "expiresAt" = EXCLUDED."expiresAt", "createdAt" = now()
        WHERE "MutationReceipt"."expiresAt" <= now()
        RETURNING key::text`
    if (rows.length === 0) throw new ReceiptRaceError()
}

export async function purgeExpiredReceipts(): Promise<number> {
    return db().$executeRaw`DELETE FROM "MutationReceipt" WHERE "expiresAt" <= now()`
}

export interface IdempotentRun<T> {
    // Runs the creation; must call recordReceipt inside its transaction.
    create: (context: IdempotencyContext) => Promise<{ status: number; data: T }>
    // Rebuilds an authorized result from a committed receipt.
    replay: (receipt: StoredReceipt) => Promise<{ status: number; data: T }>
}

export async function runIdempotent<T>(context: IdempotencyContext, run: IdempotentRun<T>): Promise<{ status: number; data: T }> {
    const existing = await findReceipt(context)
    if (existing) return run.replay(existing)
    try {
        return await run.create(context)
    } catch (error) {
        if (!(error instanceof ReceiptRaceError)) throw error
        const winner = await findReceipt(context)
        if (!winner) throw new AppError("CONFLICT")
        return run.replay(winner)
    }
}
