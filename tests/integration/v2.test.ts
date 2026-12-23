import { randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { db } from "../../lib/server/db/prisma"
import { inboxHub } from "../../lib/server/notifications/stream"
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
    await inboxHub().shutdown()
    await app.close()
})

describe("notifications (V2)", () => {
    it("creates, withdraws and reads notifications for likes, replies and follows", async () => {
        const post = await ana.client.post("/api/posts", { content: "notify me" }, { idempotencyKey: randomUUID() })
        await ben.client.post("/api/likes", { postId: post.body.data.id })
        await ben.client.post("/api/comments", { postId: post.body.data.id, content: "hello" }, { idempotencyKey: randomUUID() })
        await ben.client.post("/api/follows", { targetId: ana.userId })
        const inbox = await ana.client.get("/api/notifications")
        expect(inbox.body.data.unreadCount).toBe(3)
        expect(inbox.body.data.items.map((item: { kind: string }) => item.kind).sort()).toEqual(["COMMENT", "FOLLOW", "LIKE"])
        expect(inbox.body.data.items[0].actor).toMatchObject({ id: ben.userId })
        await ben.client.delete(`/api/likes?postId=${post.body.data.id}`)
        expect((await ana.client.get("/api/notifications")).body.data.unreadCount).toBe(2)
        const first = (await ana.client.get("/api/notifications?filter=unread")).body.data.items[0]
        const read = await ana.client.patch(`/api/notifications/${first.id}/read`, {})
        expect(read.body.data).toEqual({ read: true, unreadCount: 1 })
        expect((await ben.client.patch(`/api/notifications/${first.id}/read`, {})).status).toBe(404)
        expect((await ana.client.post("/api/notifications/read-all", {})).body.data).toEqual({ read: true, unreadCount: 0 })
    })

    it("respects preferences, mutes and blocks", async () => {
        const preferences = await ana.client.patch("/api/account/notification-preferences", { likes: false })
        expect(preferences.body.data).toEqual({ likes: false, comments: true, follows: true, pauseAll: false })
        const post = await ana.client.post("/api/posts", { content: "quiet please" }, { idempotencyKey: randomUUID() })
        await ben.client.post("/api/likes", { postId: post.body.data.id })
        expect(await db().notification.count({ where: { recipientId: ana.userId, kind: "LIKE", postId: post.body.data.id } })).toBe(0)
        await ana.client.patch("/api/account/notification-preferences", { likes: true })
        await ana.client.post("/api/mutes", { targetId: ben.userId })
        await ben.client.post("/api/comments", { postId: post.body.data.id, content: "muted reply" }, { idempotencyKey: randomUUID() })
        expect((await ana.client.get("/api/notifications?filter=unread")).body.data.unreadCount).toBe(0)
        await ana.client.delete(`/api/mutes?targetId=${ben.userId}`)
    })

    it("streams a content-free inbox signal after commit and limits streams per member (D-23)", async () => {
        const cookie = [...ana.client.cookies].map(([name, value]) => `${name}=${value}`).join("; ")
        const controller = new AbortController()
        const response = await fetch(`${app.base}/api/notifications/stream`, { headers: { cookie }, signal: controller.signal })
        expect(response.status).toBe(200)
        expect(response.headers.get("content-type")).toContain("text/event-stream")
        const reader = response.body!.getReader()
        const decoder = new TextDecoder()
        let text = ""
        const readUntil = async (needle: string) => {
            const deadline = Date.now() + 5000
            while (!text.includes(needle) && Date.now() < deadline) {
                const { value, done } = await reader.read()
                if (done) break
                text += decoder.decode(value)
            }
            return text.includes(needle)
        }
        expect(await readUntil("event: ready")).toBe(true)
        await ben.client.post("/api/follows", { targetId: ana.userId }).then(() => ben.client.delete(`/api/follows?targetId=${ana.userId}`))
        await ben.client.post("/api/follows", { targetId: ana.userId })
        expect(await readUntil("event: inbox.changed")).toBe(true)
        expect(text).not.toContain(ben.username)
        const extra = [] as AbortController[]
        for (let i = 0; i < 2; i++) {
            const more = new AbortController()
            extra.push(more)
            const ok = await fetch(`${app.base}/api/notifications/stream`, { headers: { cookie }, signal: more.signal })
            expect(ok.status).toBe(200)
        }
        const refused = await fetch(`${app.base}/api/notifications/stream`, { headers: { cookie } })
        expect(refused.status).toBe(429)
        await refused.text()
        controller.abort()
        for (const more of extra) more.abort()
    })
})

describe("search (V2)", () => {
    it("finds visible posts by words and people by handle", async () => {
        await ben.client.post("/api/posts", { content: "Mangrove roots hold the shoreline" }, { idempotencyKey: randomUUID() })
        await ben.client.post("/api/posts", { content: "Nothing related here" }, { idempotencyKey: randomUUID() })
        const posts = await ana.client.get("/api/search?type=posts&q=mangrove%20roots")
        expect(posts.status).toBe(200)
        expect(posts.body.data.items.map((item: { content: string }) => item.content)).toEqual(["Mangrove roots hold the shoreline"])
        const people = await ana.client.get(`/api/search?type=people&q=${ben.username.slice(0, 8)}`)
        expect(people.body.data.items.map((item: { id: number }) => item.id)).toContain(ben.userId)
        await ben.client.post("/api/blocks", { targetId: ana.userId })
        expect((await ana.client.get("/api/search?type=posts&q=mangrove")).body.data.items).toHaveLength(0)
        await ben.client.delete(`/api/blocks?targetId=${ana.userId}`)
        expect((await ana.client.get("/api/search?type=posts&q=")).status).toBe(400)
    })
})

describe("analytics (V2)", () => {
    it("returns personal trends by UTC day with definitions", async () => {
        const trend = await ana.client.get("/api/analytics/me?range=7&timezone=Asia/Qatar")
        expect(trend.status).toBe(200)
        expect(trend.body.data.buckets).toHaveLength(7)
        const today = trend.body.data.buckets.at(-1)
        expect(today.values.postsPublished).toBeGreaterThan(0)
        expect(trend.body.data.definitions.followersGained).toBeDefined()
        // Members read these next to the charts: no event names or decision IDs (P-037).
        for (const definition of Object.values(trend.body.data.definitions as Record<string, string>)) {
            expect(definition).not.toMatch(/\b[A-Z]{2,}(?:_[A-Z]+)+\b|\b[DIP]-\d{2}\b/)
        }
        expect((await ana.client.get("/api/analytics/me?range=7&timezone=Mars/Base")).status).toBe(400)
        expect((await ana.client.get("/api/admin/analytics?range=30")).status).toBe(403)
    })
})
