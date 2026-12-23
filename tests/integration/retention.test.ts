import { randomBytes } from "node:crypto"
import { describe, expect, it } from "vitest"
import { db } from "../../lib/server/db/prisma"
import { runRetentionSweep } from "../../lib/server/worker/periodic"
import { createUser } from "../helpers/factories"

// The hourly retention sweep (MINGROVE section 6.6, PLAN section 9.1): every
// statement runs, expired records go and current ones stay.

const DAY = 86_400_000

async function session(userId: number, options: { revokedDaysAgo?: number; expiredDaysAgo?: number }) {
    const now = Date.now()
    const authenticatedAt = new Date(now - 40 * DAY)
    const idle = options.expiredDaysAgo !== undefined ? new Date(now - options.expiredDaysAgo * DAY) : new Date(now + 7 * DAY)
    return db().session.create({
        data: {
            userId, tokenDigest: randomBytes(32), authVersion: 0, authenticatedAt,
            lastSeenAt: new Date(idle.getTime() - 1000), idleExpiresAt: idle, absoluteExpiresAt: new Date(idle.getTime() + DAY),
            revokedAt: options.revokedDaysAgo !== undefined ? new Date(now - options.revokedDaysAgo * DAY) : null
        },
        select: { id: true }
    })
}

describe("retention sweep", () => {
    it("removes expired authentication records and old activity, keeping current ones", async () => {
        const user = await createUser()
        const revokedLongAgo = await session(user.id, { revokedDaysAgo: 2 })
        const revokedJustNow = await session(user.id, { revokedDaysAgo: 0.1 })
        const expiredLongAgo = await session(user.id, { expiredDaysAgo: 3 })
        const active = await session(user.id, {})
        const oldEvent = await db().activityEvent.create({ data: { kind: "POST_CREATED", actorId: user.id, occurredAt: new Date(Date.now() - 181 * DAY) } })
        const recentEvent = await db().activityEvent.create({ data: { kind: "POST_CREATED", actorId: user.id, occurredAt: new Date(Date.now() - DAY) } })

        const counts = await runRetentionSweep()
        expect(counts).toBeTruthy()

        const remaining = new Set((await db().session.findMany({ where: { userId: user.id }, select: { id: true } })).map(row => row.id))
        expect(remaining.has(revokedLongAgo.id)).toBe(false)
        expect(remaining.has(expiredLongAgo.id)).toBe(false)
        expect(remaining.has(revokedJustNow.id)).toBe(true)
        expect(remaining.has(active.id)).toBe(true)
        expect(await db().activityEvent.findUnique({ where: { id: oldEvent.id } })).toBeNull()
        expect(await db().activityEvent.findUnique({ where: { id: recentEvent.id } })).not.toBeNull()
    })
})
