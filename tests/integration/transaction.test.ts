import { describe, expect, it } from "vitest"
import { db } from "../../lib/server/db/prisma"
import { RetriesExhaustedError, isRetryableDatabaseError, lockPair, pgErrorCode, withTransaction } from "../../lib/server/db/transaction"

// WP2 exit criterion: deadlock and lock-timeout retries proven through Prisma.
async function makeUsers(count: number): Promise<number[]> {
    const ids: number[] = []
    for (let i = 0; i < count; i++) {
        const user = await db().user.create({
            data: {
                username: `tx_user_${i}_${Date.now() % 100000}`,
                displayName: `Tx ${i}`,
                email: `tx${i}_${Date.now()}@example.test`,
                passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA"
            }
        })
        ids.push(user.id)
    }
    return ids
}

describe("transaction helper", () => {
    it("runs at READ COMMITTED with the contract's timeouts", async () => {
        const settings = await withTransaction(async tx =>
            tx.$queryRaw<{ iso: string; lock: string; stmt: string }[]>`SELECT current_setting('transaction_isolation') AS iso, current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS stmt`)
        expect(settings[0]).toEqual({ iso: "read committed", lock: "2s", stmt: "5s" })
    })

    it("classifies a lock timeout raised through Prisma as retryable and retries it", async () => {
        const [a] = await makeUsers(1)
        let attempts = 0
        let release!: () => void
        const held = new Promise<void>(resolve => { release = resolve })
        const blocker = withTransaction(async tx => {
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${a} FOR UPDATE`
            await held
        }, { timeoutMs: 20_000 })
        await new Promise(resolve => setTimeout(resolve, 100))
        const contender = withTransaction(async tx => {
            attempts++
            if (attempts === 2) release()
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${a} FOR UPDATE`
            return "locked"
        }, { lockTimeoutMs: 300 })
        await expect(contender).resolves.toBe("locked")
        await blocker
        expect(attempts).toBeGreaterThanOrEqual(2)
    })

    it("retries a deadlock and reports exhausted retries", async () => {
        const [a, b] = await makeUsers(2)
        // Two transactions take the pair of rows in opposite orders: one of
        // them is the deadlock victim and is retried.
        let barrier = 0
        const waitBoth = async () => {
            barrier++
            while (barrier < 2) await new Promise(resolve => setTimeout(resolve, 5))
        }
        const run = (first: number, second: number) => withTransaction(async tx => {
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${first} FOR UPDATE`
            await waitBoth()
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${second} FOR UPDATE`
            return first
        }, { lockTimeoutMs: 5000 })
        const results = await Promise.all([run(a, b), run(b, a)])
        expect(results.sort()).toEqual([a, b].sort())

        let observed: unknown
        try {
            await withTransaction(async () => {
                const error = Object.assign(new Error("deadlock detected"), { code: "40P01" })
                throw error
            })
        } catch (error) {
            observed = error
        }
        expect(observed).toBeInstanceOf(RetriesExhaustedError)
    })

    it("does not retry other errors", async () => {
        let attempts = 0
        await expect(withTransaction(async tx => {
            attempts++
            await tx.$executeRaw`INSERT INTO "Follow" ("followerId", "followingId") VALUES (1, 1)`
        })).rejects.toSatisfy((error: unknown) => !isRetryableDatabaseError(error) && pgErrorCode(error) !== null)
        expect(attempts).toBe(1)
    })

    it("serializes a member pair with the two-key advisory lock", async () => {
        const [a, b] = await makeUsers(2)
        const order: string[] = []
        let release!: () => void
        const held = new Promise<void>(resolve => { release = resolve })
        const first = withTransaction(async tx => {
            await lockPair(tx, a, b)
            order.push("first-locked")
            await held
            order.push("first-done")
        }, { timeoutMs: 20_000 })
        await new Promise(resolve => setTimeout(resolve, 100))
        const second = withTransaction(async tx => {
            await lockPair(tx, b, a)
            order.push("second-locked")
        })
        await new Promise(resolve => setTimeout(resolve, 200))
        release()
        await Promise.all([first, second])
        expect(order).toEqual(["first-locked", "first-done", "second-locked"])
    })
})
