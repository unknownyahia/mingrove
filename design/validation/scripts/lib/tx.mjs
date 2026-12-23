// Reference implementation of the transaction and concurrency contract
// (MINGROVE section 6, "Transaction and concurrency contract"; DECISIONS D-01).
// The application ports this to lib/server/db/transaction.ts with the Prisma
// interactive-transaction client; the SQL and the rules are the same.
//
// Rules this module encodes:
// 1. Every service transaction runs at READ COMMITTED. REPEATABLE READ and
//    SERIALIZABLE are not used in V1 (see the negative control in
//    verify-database.mjs for why REPEATABLE READ breaks lock-then-check).
// 2. Locks are taken in their own statements, before any check that depends
//    on them, in this global order: member rows (ascending id), member-pair
//    advisory locks (ascending pair), then resource rows (post, then comment,
//    then others). Never lock a member row after a resource row.
// 3. lock_timeout 2 s and statement_timeout 5 s per transaction. Deadlock
//    (40P01) and lock timeout (55P03) are retried, three attempts in total,
//    with a short jittered pause. Any other error is returned to the caller.
// 4. A retried function must not have side effects outside the transaction:
//    email, uploads and other external work are queued as MaintenanceJob rows.
import { setTimeout as pause } from "node:timers/promises"

export const RETRYABLE_CODES = new Set(["40P01", "55P03"])

export async function withTransaction(pool, work, options = {}) {
    const { lockTimeoutMs = 2000, statementTimeoutMs = 5000, attempts = 3, onRetry } = options
    for (let attempt = 1; ; attempt++) {
        const client = await pool.connect()
        try {
            await client.query("BEGIN ISOLATION LEVEL READ COMMITTED")
            await client.query(
                "SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)",
                [`${lockTimeoutMs}ms`, `${statementTimeoutMs}ms`]
            )
            const result = await work(client)
            await client.query("COMMIT")
            return result
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {})
            if (!RETRYABLE_CODES.has(error.code) || attempt >= attempts) throw error
            onRetry?.(error, attempt)
            await pause(20 * attempt + Math.floor(Math.random() * 20))
        } finally {
            client.release()
        }
    }
}

function sortedIds(ids) {
    return [...new Set(ids.map(Number))].sort((x, y) => x - y)
}

// Shared locks on the members an interaction involves (actor, target, post
// author). Shared locks do not conflict with each other, so many members can
// like or reply to one author at once; they do conflict with the FOR UPDATE
// taken by lifecycle, moderation and role changes, which therefore wait for
// in-flight interactions and are seen by every later one.
export async function shareMembers(client, ids) {
    const { rows } = await client.query(
        'SELECT id, "identityKey", lifecycle, moderation FROM "User" WHERE id = ANY($1::int[]) ORDER BY id FOR SHARE',
        [sortedIds(ids)]
    )
    return new Map(rows.map(row => [row.id, row]))
}

// Exclusive locks for lifecycle, moderation, role, credential and profile changes.
export async function lockMembers(client, ids) {
    const { rows } = await client.query(
        'SELECT id, "identityKey", lifecycle, moderation FROM "User" WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE',
        [sortedIds(ids)]
    )
    return new Map(rows.map(row => [row.id, row]))
}

// Exclusive transaction-scoped lock on an unordered member pair. Follow,
// unfollow, block, unblock, like and comment between two members all take it,
// so a block and any interaction between the same two members are serialized.
// The two-key advisory lock space is reserved for member pairs.
export async function lockPair(client, x, y) {
    const [low, high] = sortedIds([x, y])
    if (low === high) return
    await client.query("SELECT pg_advisory_xact_lock($1::int, $2::int)", [low, high])
}

export function isEligible(member) {
    return Boolean(member) && member.lifecycle === "ACTIVE" && member.moderation === "CLEAR"
}
