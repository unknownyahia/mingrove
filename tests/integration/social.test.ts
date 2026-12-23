import { randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { db } from "../../lib/server/db/prisma"
import { startApp } from "../helpers/app"
import { type ActiveMember, registerActiveMember } from "../helpers/auth"
import type { RunningServer } from "../helpers/http"

let app: RunningServer
let ana: ActiveMember
let ben: ActiveMember
let cai: ActiveMember

beforeAll(async () => {
    app = await startApp()
    ana = await registerActiveMember(app.base, { displayName: "Ana Willow" })
    ben = await registerActiveMember(app.base, { displayName: "Ben Alder" })
    cai = await registerActiveMember(app.base, { displayName: "Cai Rowan" })
})
afterAll(async () => {
    await app.close()
})

async function post(member: ActiveMember, content: string) {
    const response = await member.client.post("/api/posts", { content }, { idempotencyKey: randomUUID() })
    expect(response.status).toBe(201)
    return response.body.data as { id: number }
}

describe("posts", () => {
    it("creates a post once per Idempotency-Key and refuses a reused key with other input", async () => {
        const key = randomUUID()
        const first = await ana.client.post("/api/posts", { content: "  First light over the mangroves  " }, { idempotencyKey: key })
        expect(first.status).toBe(201)
        expect(first.body.data).toMatchObject({ content: "First light over the mangroves", author: { id: ana.userId }, counts: { likes: 0, comments: 0 } })
        const retry = await ana.client.post("/api/posts", { content: "  First light over the mangroves  " }, { idempotencyKey: key })
        expect(retry.status).toBe(201)
        expect(retry.body.data.id).toBe(first.body.data.id)
        const conflict = await ana.client.post("/api/posts", { content: "Something else" }, { idempotencyKey: key })
        expect(conflict.status).toBe(409)
        expect(conflict.body.error.code).toBe("IDEMPOTENCY_CONFLICT")
        const missing = await ana.client.post("/api/posts", { content: "No key" })
        expect(missing.status).toBe(400)
        expect(await db().post.count({ where: { authorId: ana.userId, content: "First light over the mangroves" } })).toBe(1)
    })

    it("validates content length in code points and refuses actor fields", async () => {
        const tooLong = await ana.client.post("/api/posts", { content: "🌿".repeat(281) }, { idempotencyKey: randomUUID() })
        expect(tooLong.status).toBe(400)
        const exact = await ana.client.post("/api/posts", { content: "🌿".repeat(280) }, { idempotencyKey: randomUUID() })
        expect(exact.status).toBe(201)
        const actor = await ana.client.post("/api/posts", { content: "hi", authorId: ben.userId }, { idempotencyKey: randomUUID() })
        expect(actor.status).toBe(400)
        const blank = await ana.client.post("/api/posts", { content: "   " }, { idempotencyKey: randomUUID() })
        expect(blank.status).toBe(400)
    })

    it("refuses repeated and unknown query parameters (parameter pollution)", async () => {
        const repeated = await ana.client.get("/api/posts?scope=latest&scope=following")
        expect(repeated.status).toBe(400)
        expect(repeated.body.error.code).toBe("VALIDATION_ERROR")
        const unknown = await ana.client.get("/api/posts?scope=latest&admin=true")
        expect(unknown.status).toBe(400)
    })

    it("builds the following feed from own and followed authors, newest first, with signed cursors", async () => {
        const dana = await registerActiveMember(app.base)
        const eli = await registerActiveMember(app.base)
        const ids: number[] = []
        for (let i = 0; i < 3; i++) ids.push((await post(eli, `eli post ${i}`)).id)
        ids.push((await post(dana, "dana own post")).id)
        expect((await dana.client.post("/api/follows", { targetId: eli.userId })).body.data).toEqual({ following: true })
        const seen: number[] = []
        let cursor: string | null = null
        let pages = 0
        do {
            const response: { status: number; body: any } = await dana.client.get(`/api/posts?scope=following&limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`)
            expect(response.status).toBe(200)
            seen.push(...response.body.data.items.map((item: { id: number }) => item.id))
            cursor = response.body.meta.nextCursor ?? null
            pages++
        } while (cursor && pages < 5)
        expect(seen).toEqual([...ids].reverse())
        const tampered = await dana.client.get(`/api/posts?scope=following&cursor=${encodeURIComponent("eyJ2IjoxfQ.AAAA")}`)
        expect(tampered.status).toBe(400)
        const otherViewer = await eli.client.get(`/api/posts?scope=following&cursor=${encodeURIComponent(
            (await dana.client.get("/api/posts?scope=following&limit=1")).body.meta.nextCursor)}`)
        expect(otherViewer.status).toBe(400)
    })

    it("hides muted authors from the feeds but not from their profile", async () => {
        const fay = await registerActiveMember(app.base)
        const gus = await registerActiveMember(app.base)
        const gusPost = await post(gus, "gus speaks")
        await fay.client.post("/api/follows", { targetId: gus.userId })
        expect((await fay.client.post("/api/mutes", { targetId: gus.userId })).body.data).toEqual({ muted: true })
        const feed = await fay.client.get("/api/posts?scope=following")
        expect(feed.body.data.items.map((item: { id: number }) => item.id)).not.toContain(gusPost.id)
        const latest = await fay.client.get("/api/posts?scope=latest")
        expect(latest.body.data.items.map((item: { id: number }) => item.id)).not.toContain(gusPost.id)
        const profile = await fay.client.get(`/api/posts?scope=profile&authorId=${gus.userId}`)
        expect(profile.body.data.items.map((item: { id: number }) => item.id)).toContain(gusPost.id)
        const mutes = await fay.client.get("/api/mutes")
        expect(mutes.body.data.items[0]).toMatchObject({ id: gus.userId })
        expect((await fay.client.delete(`/api/mutes?targetId=${gus.userId}`)).body.data).toEqual({ muted: false })
    })

    it("lets only the author delete a post and journals the deletion", async () => {
        const created = await post(ana, "to be deleted")
        const denied = await ben.client.delete(`/api/posts/${created.id}`)
        expect(denied.status).toBe(403)
        const deleted = await ana.client.delete(`/api/posts/${created.id}`)
        expect(deleted.body.data).toEqual({ deleted: true, id: created.id })
        const again = await ana.client.delete(`/api/posts/${created.id}`)
        expect(again.status).toBe(404)
        expect((await ben.client.get(`/api/posts/${created.id}`)).status).toBe(404)
        const entries = await db().privacyJournal.findMany({ where: { kind: "CONTENT_STATE" } })
        expect(entries.some(entry => (entry.payload as { state: string }).state === "DELETED")).toBe(true)
    })

    it("edits a post with an expected version (V2)", async () => {
        const created = await post(ana, "draft text")
        const edited = await ana.client.patch(`/api/posts/${created.id}`, { expectedVersion: 1, content: "final text" })
        expect(edited.status).toBe(200)
        expect(edited.body.data).toMatchObject({ content: "final text", version: 2 })
        expect(edited.body.data.editedAt).not.toBeNull()
        const stale = await ana.client.patch(`/api/posts/${created.id}`, { expectedVersion: 1, content: "late" })
        expect(stale.body.error.code).toBe("STALE_VERSION")
        const other = await ben.client.patch(`/api/posts/${created.id}`, { expectedVersion: 2, content: "not mine" })
        expect(other.status).toBe(403)
    })
})

describe("comments", () => {
    it("lists replies oldest first and lets the post author remove any reply", async () => {
        const created = await post(ana, "reply here")
        const first = await ben.client.post("/api/comments", { postId: created.id, content: "first reply" }, { idempotencyKey: randomUUID() })
        expect(first.status).toBe(201)
        const second = await cai.client.post("/api/comments", { postId: created.id, content: "second reply" }, { idempotencyKey: randomUUID() })
        expect(second.status).toBe(201)
        const list = await cai.client.get(`/api/posts/${created.id}/comments`)
        expect(list.body.data.items.map((item: { content: string }) => item.content)).toEqual(["first reply", "second reply"])
        expect(list.body.data.items[1].capabilities).toEqual({ canDelete: true, canReport: false })
        const denied = await cai.client.delete(`/api/comments/${first.body.data.id}`)
        expect(denied.status).toBe(403)
        const byPostOwner = await ana.client.delete(`/api/comments/${first.body.data.id}`)
        expect(byPostOwner.status).toBe(200)
        const detail = await ana.client.get(`/api/posts/${created.id}`)
        expect(detail.body.data.counts.comments).toBe(1)
    })

    it("refuses replies to posts the member cannot see", async () => {
        const hidden = await post(cai, "hidden later")
        await db().post.update({ where: { id: hidden.id }, data: { moderation: "HIDDEN" } })
        const reply = await ben.client.post("/api/comments", { postId: hidden.id, content: "hello?" }, { idempotencyKey: randomUUID() })
        expect(reply.status).toBe(404)
    })
})

describe("likes and follows", () => {
    it("treats likes as desired state and counts only visible likers", async () => {
        const created = await post(ana, "like me")
        expect((await ben.client.post("/api/likes", { postId: created.id })).body.data).toEqual({ liked: true, likeCount: 1 })
        expect((await ben.client.post("/api/likes", { postId: created.id })).body.data).toEqual({ liked: true, likeCount: 1 })
        expect((await cai.client.post("/api/likes", { postId: created.id })).body.data.likeCount).toBe(2)
        expect((await ben.client.delete(`/api/likes?postId=${created.id}`)).body.data).toEqual({ liked: false, likeCount: 1 })
        const notifications = await db().notification.count({ where: { recipientId: ana.userId, kind: "LIKE", withdrawnAt: null } })
        expect(notifications).toBe(1)
    })

    it("refuses self-follows and lists followers with current visibility", async () => {
        const self = await ana.client.post("/api/follows", { targetId: ana.userId })
        expect(self.status).toBe(400)
        await ben.client.post("/api/follows", { targetId: ana.userId })
        const followers = await cai.client.get(`/api/users/${ana.userId}/followers`)
        expect(followers.body.data.items.map((item: { id: number }) => item.id)).toContain(ben.userId)
        await db().user.update({ where: { id: ben.userId }, data: { lifecycle: "DEACTIVATED", deactivatedAt: new Date() } })
        const after = await cai.client.get(`/api/users/${ana.userId}/followers`)
        expect(after.body.data.items.map((item: { id: number }) => item.id)).not.toContain(ben.userId)
        await db().user.update({ where: { id: ben.userId }, data: { lifecycle: "ACTIVE", deactivatedAt: null } })
    })
})

describe("blocks", () => {
    it("removes follows both ways, hides content in both directions and is journaled", async () => {
        const hal = await registerActiveMember(app.base)
        const ivy = await registerActiveMember(app.base)
        const ivyPost = await post(ivy, "ivy writes")
        await hal.client.post("/api/follows", { targetId: ivy.userId })
        await ivy.client.post("/api/follows", { targetId: hal.userId })
        expect((await hal.client.post("/api/blocks", { targetId: ivy.userId })).body.data).toEqual({ blocked: true })
        expect(await db().follow.count({ where: { OR: [{ followerId: hal.userId, followingId: ivy.userId }, { followerId: ivy.userId, followingId: hal.userId }] } })).toBe(0)
        expect((await hal.client.get(`/api/posts/${ivyPost.id}`)).status).toBe(404)
        expect((await ivy.client.get(`/api/users/${hal.userId}`)).status).toBe(404)
        expect((await ivy.client.post("/api/follows", { targetId: hal.userId })).status).toBe(404)
        const blocks = await hal.client.get("/api/blocks")
        expect(blocks.body.data.items[0]).toMatchObject({ id: ivy.userId, username: ivy.username })
        const users = await db().user.findMany({ where: { id: { in: [hal.userId, ivy.userId] } }, select: { id: true, identityKey: true } })
        const keyOf = (id: number) => users.find(user => user.id === id)!.identityKey
        const journal = await db().privacyJournal.findMany({ where: { scopeKey: `block:${keyOf(hal.userId)}:${keyOf(ivy.userId)}` } })
        expect(journal.map(entry => entry.payload)).toEqual([{ blocked: true, by: "member" }])
        expect((await hal.client.delete(`/api/blocks?targetId=${ivy.userId}`)).body.data).toEqual({ blocked: false })
        expect((await hal.client.get(`/api/posts/${ivyPost.id}`)).status).toBe(200)
    })
})

describe("profiles and people", () => {
    it("updates the own profile with a concurrency stamp and journals the field names", async () => {
        const me = await ana.client.get(`/api/users/${ana.userId}`)
        expect(me.body.data.updatedAt).toBeDefined()
        const updated = await ana.client.put(`/api/users/${ana.userId}`, { expectedUpdatedAt: me.body.data.updatedAt, bio: "Grows mangroves", displayName: "Ana W." })
        expect(updated.status).toBe(200)
        expect(updated.body.data).toMatchObject({ bio: "Grows mangroves", displayName: "Ana W." })
        const stale = await ana.client.put(`/api/users/${ana.userId}`, { expectedUpdatedAt: me.body.data.updatedAt, bio: "again" })
        expect(stale.body.error.code).toBe("STALE_VERSION")
        const taken = await ana.client.put(`/api/users/${ana.userId}`, { expectedUpdatedAt: updated.body.data.updatedAt, username: ben.username })
        expect(taken.body.error.code).toBe("CONFLICT")
        const other = await ben.client.put(`/api/users/${ana.userId}`, { expectedUpdatedAt: updated.body.data.updatedAt, bio: "hacked" })
        expect(other.status).toBe(403)
        const user = await db().user.findUniqueOrThrow({ where: { id: ana.userId }, select: { identityKey: true } })
        const journal = await db().privacyJournal.findMany({ where: { scopeKey: `profile:${user.identityKey}` } })
        expect(journal[0].payload).toEqual({ fields: ["displayName", "bio"], by: "member" })
        const publicView = await ben.client.get(`/api/users/${ana.userId}`)
        expect(publicView.body.data.updatedAt).toBeUndefined()
        expect(JSON.stringify(publicView.body)).not.toContain("@example.test")
    })

    it("searches people by handle, name or bio and suggests accounts not yet followed", async () => {
        const search = await cai.client.get("/api/users?q=MANGROVES")
        expect(search.body.data.items.map((item: { id: number }) => item.id)).toContain(ana.userId)
        const suggested = await cai.client.get("/api/users?mode=suggested&limit=10")
        const ids = suggested.body.data.items.map((item: { id: number }) => item.id)
        expect(ids).not.toContain(cai.userId)
        await cai.client.post("/api/follows", { targetId: ana.userId })
        const after = await cai.client.get("/api/users?mode=suggested&limit=10")
        expect(after.body.data.items.map((item: { id: number }) => item.id)).not.toContain(ana.userId)
        expect((await cai.client.get("/api/users?mode=suggested&limit=11")).status).toBe(400)
        expect((await cai.client.get("/api/users?q=a&q=b")).status).toBe(400)
    })
})

describe("bookmarks (V2)", () => {
    it("saves visible posts and drops them when they become invisible", async () => {
        const created = await post(ben, "save me")
        expect((await cai.client.post("/api/bookmarks", { postId: created.id })).body.data).toEqual({ saved: true })
        const list = await cai.client.get("/api/bookmarks")
        expect(list.body.data.items[0]).toMatchObject({ id: created.id, viewer: { saved: true } })
        await ben.client.post("/api/blocks", { targetId: cai.userId })
        expect((await cai.client.get("/api/bookmarks")).body.data.items).toHaveLength(0)
        await ben.client.delete(`/api/blocks?targetId=${cai.userId}`)
        expect((await cai.client.delete(`/api/bookmarks?postId=${created.id}`)).body.data).toEqual({ saved: false })
    })
})

describe("community statistics", () => {
    it("counts eligible members and visible content, the same for every viewer", async () => {
        const stats = await ana.client.get("/api/stats")
        expect(stats.status).toBe(200)
        const data = stats.body.data
        expect(data.totalUsers).toBe(await db().user.count({ where: { lifecycle: "ACTIVE", moderation: "CLEAR", emailVerifiedAt: { not: null } } }))
        expect(data.averagePostsPerUser).toBeCloseTo(data.totalPosts / data.totalUsers)
        const fromOther = await ben.client.get("/api/stats")
        expect(fromOther.body.data.mostFrequentWord).toEqual(data.mostFrequentWord)
    })
})
