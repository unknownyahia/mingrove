import { createHash, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import Ajv2020 from "ajv/dist/2020"
import addFormats from "ajv-formats"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { resetConfigForTests } from "../../lib/server/config"
import { db } from "../../lib/server/db/prisma"
import { reconcile, shipAll, shipSegment, verifyChain } from "../../lib/server/privacy/journal"
import { journalStore, type ObjectStore } from "../../lib/server/storage/store"
import { startApp } from "../helpers/app"
import { type ActiveMember, registerActiveMember } from "../helpers/auth"
import type { RunningServer } from "../helpers/http"

let app: RunningServer
let ana: ActiveMember
let ben: ActiveMember

beforeAll(async () => {
    app = await startApp()
    ana = await registerActiveMember(app.base)
    ben = await registerActiveMember(app.base)
})
afterAll(async () => {
    await app.close()
})

const schema = JSON.parse(readFileSync(new URL("../../design/api/journal-segment.schema.json", import.meta.url), "utf8"))
const ajv = new Ajv2020({ strict: false })
addFormats(ajv)
ajv.addSchema(schema)
const header = ajv.compile({ $ref: `${schema.$id}#/$defs/header` })
const entry = ajv.compile({ $ref: `${schema.$id}#/$defs/entry` })

describe("shipping (D-10)", () => {
    it("ships chained segments whose lines match the segment schema", async () => {
        await ana.client.post("/api/blocks", { targetId: ben.userId })
        await ana.client.delete(`/api/blocks?targetId=${ben.userId}`)
        expect(await shipAll()).toBeGreaterThan(0)
        const chain = await verifyChain()
        expect(chain.length).toBeGreaterThan(0)
        for (const segment of chain) {
            const body = (await journalStore().getBuffer(segment.key))!.toString("utf8")
            const [first, ...lines] = body.trimEnd().split("\n")
            expect(header(JSON.parse(first))).toBe(true)
            for (const line of lines) expect(entry(JSON.parse(line)), line).toBe(true)
        }
        expect(await db().privacyJournal.count({ where: { segmentId: null } })).toBe(0)
    })

    it("retries a failed upload with byte-identical content and detects tampering", async () => {
        await ana.client.post("/api/blocks", { targetId: ben.userId })
        const real = journalStore()
        const failing: ObjectStore = { ...real, put: async () => { throw new Error("network down") }, list: real.list.bind(real), get: real.get.bind(real), getBuffer: real.getBuffer.bind(real), delete: real.delete.bind(real), health: real.health.bind(real) }
        await expect(shipSegment(failing)).rejects.toThrow("network down")
        const pending = await db().journalSegment.findFirstOrThrow({ where: { uploadedAt: null } })
        const shipped = await shipSegment(real)
        expect(shipped?.objectKey).toBe(pending.objectKey)
        const stored = (await real.getBuffer(pending.objectKey))!
        expect(Buffer.from(pending.sha256).equals(createHash("sha256").update(stored).digest())).toBe(true)
        await verifyChain()
        // Tampering with a stored segment breaks the chain.
        await real.put(pending.objectKey, Buffer.from(stored.toString("utf8").replace('"blocked":true', '"blocked":false')), "application/x-ndjson")
        await expect(verifyChain()).rejects.toThrow(/does not match its recorded hash/)
        await real.put(pending.objectKey, stored, "application/x-ndjson")
        await verifyChain()
        await ana.client.delete(`/api/blocks?targetId=${ben.userId}`)
        await shipAll()
    })
})

describe("object-lock retention", () => {
    async function shipCapturingOptions() {
        const real = journalStore()
        const seen: Array<{ retainUntil?: Date }> = []
        const capturing: ObjectStore = {
            put: async (key, body, contentType, options) => {
                seen.push(options ?? {})
                await real.put(key, body, contentType, options)
            },
            list: real.list.bind(real), get: real.get.bind(real), getBuffer: real.getBuffer.bind(real), delete: real.delete.bind(real), health: real.health.bind(real)
        }
        await shipAll(capturing)
        return seen
    }

    it("asks for 40-day retention by default and for none when JOURNAL_OBJECT_LOCK is off", async () => {
        await ana.client.post("/api/blocks", { targetId: ben.userId })
        const locked = await shipCapturingOptions()
        expect(locked.length).toBeGreaterThan(0)
        for (const options of locked) {
            const days = (options.retainUntil!.getTime() - Date.now()) / 86_400_000
            expect(days).toBeGreaterThan(39.9)
            expect(days).toBeLessThanOrEqual(40)
        }
        process.env.JOURNAL_OBJECT_LOCK = "false"
        resetConfigForTests()
        try {
            await ana.client.delete(`/api/blocks?targetId=${ben.userId}`)
            const unlocked = await shipCapturingOptions()
            expect(unlocked.length).toBeGreaterThan(0)
            for (const options of unlocked) expect(options.retainUntil).toBeUndefined()
        } finally {
            delete process.env.JOURNAL_OBJECT_LOCK
            resetConfigForTests()
        }
        await verifyChain()
    })
})

describe("privacy-aware restore", () => {
    it("re-applies privacy changes made after the recovery point and is idempotent", async () => {
        // State at the recovery point: a follow, a post and a profile.
        await ben.client.post("/api/follows", { targetId: ana.userId })
        const post = await ana.client.post("/api/posts", { content: "restore me not" }, { idempotencyKey: randomUUID() })
        await shipAll()
        const snapshot = {
            follow: await db().follow.findFirstOrThrow({ where: { followerId: ben.userId, followingId: ana.userId } }),
            post: await db().post.findUniqueOrThrow({ where: { id: post.body.data.id } }),
            ana: await db().user.findUniqueOrThrow({ where: { id: ana.userId } }),
            journalMax: (await db().privacyJournal.aggregate({ _max: { seq: true } }))._max.seq!,
            segmentMax: (await db().journalSegment.aggregate({ _max: { id: true } }))._max.id!
        }
        // Privacy changes after the recovery point, shipped before the loss.
        await ana.client.post("/api/blocks", { targetId: ben.userId })
        await ana.client.delete(`/api/posts/${post.body.data.id}`)
        const me = await ana.client.get(`/api/users/${ana.userId}`)
        await ana.client.put(`/api/users/${ana.userId}`, { expectedUpdatedAt: me.body.data.updatedAt, bio: "private now" })
        await shipAll()
        // Emulate the restore: the database goes back to the recovery point.
        await db().$transaction(async tx => {
            await tx.privacyJournal.deleteMany({ where: { seq: { gt: snapshot.journalMax } } })
            await tx.journalSegment.deleteMany({ where: { id: { gt: snapshot.segmentMax } } })
            await tx.block.deleteMany({ where: { blockerId: ana.userId } })
            await tx.follow.create({ data: { id: snapshot.follow.id, followerId: ben.userId, followingId: ana.userId, createdAt: snapshot.follow.createdAt } })
            await tx.post.create({ data: { id: snapshot.post.id, resourceKey: snapshot.post.resourceKey, authorId: ana.userId, content: snapshot.post.content, createdAt: snapshot.post.createdAt } })
            await tx.user.update({ where: { id: ana.userId }, data: { bio: snapshot.ana.bio } })
        })
        const result = await reconcile()
        expect(result.imported).toBeGreaterThanOrEqual(3)
        expect(await db().block.count({ where: { blockerId: ana.userId, blockedId: ben.userId } })).toBe(1)
        expect(await db().follow.count({ where: { followerId: ben.userId, followingId: ana.userId } })).toBe(0)
        expect(await db().post.count({ where: { id: post.body.data.id } })).toBe(0)
        expect((await db().user.findUniqueOrThrow({ where: { id: ana.userId } })).bio).toBe("")
        expect(await db().session.count({ where: { revokedAt: null } })).toBe(0)
        const again = await reconcile()
        expect(again.imported).toBe(0)
        const next = await db().$queryRaw<{ seq: bigint }[]>`SELECT nextval(pg_get_serial_sequence('"PrivacyJournal"', 'seq')) AS seq`
        expect(next[0].seq > snapshot.journalMax).toBe(true)
    })
})
