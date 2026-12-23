import { randomUUID } from "node:crypto"
import sharp from "sharp"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { db } from "../../lib/server/db/prisma"
import { mediaStore } from "../../lib/server/storage/store"
import { runPendingJobs } from "../../lib/server/worker/runner"
import { startApp } from "../helpers/app"
import { type ActiveMember, registerActiveMember } from "../helpers/auth"
import type { RunningServer, TestClient } from "../helpers/http"

let app: RunningServer
let owner: ActiveMember
let viewer: ActiveMember

beforeAll(async () => {
    app = await startApp()
    owner = await registerActiveMember(app.base)
    viewer = await registerActiveMember(app.base)
})
afterAll(async () => {
    await app.close()
})

async function image(width: number, height: number, format: "png" | "jpeg" | "webp" = "png") {
    return sharp({ create: { width, height, channels: 3, background: { r: 36, g: 91, b: 76 } } })[format]().toBuffer()
}

async function upload(client: TestClient, purpose: "AVATAR" | "POST", data: Buffer, type = "image/png", key = randomUUID()) {
    const form = new FormData()
    form.append("purpose", purpose)
    form.append("file", new Blob([new Uint8Array(data)], { type }), "picture")
    return client.request("POST", "/api/uploads", { body: form, idempotencyKey: key })
}

describe("uploads", () => {
    it("stages a post image as two WebP variants within bounds", async () => {
        const response = await upload(owner.client, "POST", await image(3000, 2000))
        expect(response.status).toBe(201)
        expect(response.body.data).toMatchObject({ purpose: "POST", state: "STAGED", width: 1600, height: 1067 })
        const variants = await db().mediaVariant.findMany({ where: { assetId: response.body.data.id }, orderBy: { kind: "asc" } })
        expect(variants.map(variant => [variant.kind, variant.width])).toEqual([["SMALL", 640], ["LARGE", 1600]])
        const stored = await mediaStore().getBuffer(variants[0].objectKey)
        expect((await sharp(stored!).metadata()).format).toBe("webp")
    })

    it("crops avatars square without enlarging small images", async () => {
        const response = await upload(owner.client, "AVATAR", await image(300, 200, "jpeg"), "image/jpeg")
        expect(response.status).toBe(201)
        expect(response.body.data).toMatchObject({ width: 200, height: 200 })
    })

    it("refuses wrong types, mismatched types, oversize files and extra parts", async () => {
        const text = await upload(owner.client, "POST", Buffer.from("not an image at all"), "image/png")
        expect(text.status).toBe(415)
        const mismatch = await upload(owner.client, "POST", await image(50, 50, "png"), "image/jpeg")
        expect(mismatch.status).toBe(415)
        const svg = await upload(owner.client, "POST", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/svg+xml")
        expect(svg.status).toBe(415)
        const big = await upload(owner.client, "AVATAR", Buffer.alloc(2 * 1024 * 1024 + 10, 1), "image/png")
        expect(big.status).toBe(413)
        const form = new FormData()
        form.append("purpose", "POST")
        form.append("file", new Blob([new Uint8Array(await image(20, 20))], { type: "image/png" }))
        form.append("extra", "x")
        const extra = await owner.client.request("POST", "/api/uploads", { body: form, idempotencyKey: randomUUID() })
        expect(extra.status).toBe(400)
        const json = await owner.client.post("/api/uploads", { purpose: "POST" }, { idempotencyKey: randomUUID() })
        expect(json.status).toBe(415)
        const noKey = await owner.client.request("POST", "/api/uploads", { body: new FormData() })
        expect(noKey.status).toBe(400)
    })

    it("replays a retried upload with the same key", async () => {
        const data = await image(120, 120)
        const key = randomUUID()
        const first = await upload(owner.client, "POST", data, "image/png", key)
        const second = await upload(owner.client, "POST", data, "image/png", key)
        expect(second.body.data.id).toBe(first.body.data.id)
        const other = await upload(owner.client, "POST", await image(121, 121), "image/png", key)
        expect(other.status).toBe(409)
    })
})

describe("attachment and delivery", () => {
    it("attaches a staged image to a post and serves it only while the post is visible", async () => {
        const staged = await upload(owner.client, "POST", await image(800, 600))
        const assetId = staged.body.data.id
        const ownerPreview = await owner.client.get(`/api/media/${assetId}?variant=small`)
        expect(ownerPreview.status).toBe(200)
        expect((await viewer.client.get(`/api/media/${assetId}`)).status).toBe(404)
        const missingAlt = await owner.client.post("/api/posts", { content: "with image", imageAssetId: assetId }, { idempotencyKey: randomUUID() })
        expect(missingAlt.status).toBe(400)
        const created = await owner.client.post("/api/posts", { content: "with image", imageAssetId: assetId, imageAltText: "A green square" }, { idempotencyKey: randomUUID() })
        expect(created.status).toBe(201)
        expect(created.body.data.image).toMatchObject({ id: assetId, altText: "A green square", width: 800, height: 600 })
        const served = await viewer.client.get(created.body.data.image.largeUrl)
        expect(served.status).toBe(200)
        expect(served.headers.get("content-type")).toBe("image/webp")
        expect(served.headers.get("cache-control")).toBe("private, max-age=300, must-revalidate")
        const etag = served.headers.get("etag")!
        const notModified = await viewer.client.get(created.body.data.image.largeUrl, { headers: { "if-none-match": etag } })
        expect(notModified.status).toBe(304)
        // Reuse of an attached asset is refused.
        const reuse = await owner.client.post("/api/posts", { content: "again", imageAssetId: assetId, imageAltText: "x" }, { idempotencyKey: randomUUID() })
        expect(reuse.status).toBe(400)
        // A block takes effect on the next request, even with a cached ETag.
        await owner.client.post("/api/blocks", { targetId: viewer.userId })
        const blocked = await viewer.client.get(created.body.data.image.largeUrl, { headers: { "if-none-match": etag } })
        expect(blocked.status).toBe(404)
        await owner.client.delete(`/api/blocks?targetId=${viewer.userId}`)
        // Deleting the post releases the image; cleanup removes the objects and gives the quota back.
        const usedBefore = await db().operationalQuota.findFirst({ where: { metric: "media.count", subjectKey: (await db().user.findUniqueOrThrow({ where: { id: owner.userId } })).identityKey } })
        await owner.client.delete(`/api/posts/${created.body.data.id}`)
        expect((await db().mediaAsset.findUniqueOrThrow({ where: { id: assetId } })).state).toBe("DELETE_PENDING")
        await runPendingJobs()
        expect((await db().mediaAsset.findUniqueOrThrow({ where: { id: assetId } })).state).toBe("DELETED")
        const keys = await db().mediaVariant.findMany({ where: { assetId }, select: { objectKey: true } })
        for (const { objectKey } of keys) expect(await mediaStore().getBuffer(objectKey)).toBeNull()
        const usedAfter = await db().operationalQuota.findFirstOrThrow({ where: { id: usedBefore!.id } })
        expect(usedAfter.usedUnits).toBe(usedBefore!.usedUnits - 1n)
    })

    it("sets and replaces an avatar, releasing the previous one", async () => {
        const first = await upload(owner.client, "AVATAR", await image(600, 600))
        const me = await owner.client.get(`/api/users/${owner.userId}`)
        const set = await owner.client.put(`/api/users/${owner.userId}`, { expectedUpdatedAt: me.body.data.updatedAt, avatarAssetId: first.body.data.id })
        expect(set.status).toBe(200)
        expect(set.body.data.avatar).toMatchObject({ id: first.body.data.id, width: 512, height: 512 })
        expect((await viewer.client.get(set.body.data.avatar.smallUrl)).status).toBe(200)
        const second = await upload(owner.client, "AVATAR", await image(400, 400))
        const replaced = await owner.client.put(`/api/users/${owner.userId}`, { expectedUpdatedAt: set.body.data.updatedAt, avatarAssetId: second.body.data.id })
        expect(replaced.body.data.avatar.id).toBe(second.body.data.id)
        expect((await db().mediaAsset.findUniqueOrThrow({ where: { id: first.body.data.id } })).state).toBe("DELETE_PENDING")
        const wrongPurpose = await upload(owner.client, "POST", await image(400, 400))
        const refused = await owner.client.put(`/api/users/${owner.userId}`, { expectedUpdatedAt: replaced.body.data.updatedAt, avatarAssetId: wrongPurpose.body.data.id })
        expect(refused.status).toBe(400)
        const removed = await owner.client.put(`/api/users/${owner.userId}`, { expectedUpdatedAt: replaced.body.data.updatedAt, avatarAssetId: null })
        expect(removed.body.data.avatar).toBeNull()
    })
})
