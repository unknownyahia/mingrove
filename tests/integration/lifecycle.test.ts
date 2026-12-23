import { createHash, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import Ajv2020 from "ajv/dist/2020"
import addFormats from "ajv-formats"
import sharp from "sharp"
import yauzl from "yauzl"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { db } from "../../lib/server/db/prisma"
import { runPendingJobs } from "../../lib/server/worker/runner"
import { startApp } from "../helpers/app"
import { allowAnotherCode, type ActiveMember, registerActiveMember, totp } from "../helpers/auth"
import { type RunningServer, TestClient } from "../helpers/http"

let app: RunningServer
beforeAll(async () => {
    app = await startApp()
})
afterAll(async () => {
    await app.close()
})

async function restrictedLogin(member: ActiveMember) {
    const client = new TestClient(app.base)
    const login = await client.post("/api/auth/login", { email: member.email, password: member.password })
    client.csrf = login.body.data.csrfToken
    await allowAnotherCode(member.userId)
    const verified = await client.post("/api/auth/mfa/challenge", { code: totp(member.secret) })
    client.csrf = verified.body.data.csrfToken
    return { client, view: verified.body.data }
}

function unzip(buffer: Buffer): Promise<Map<string, Buffer>> {
    return new Promise((resolve, reject) => {
        yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
            if (error || !zip) return reject(error)
            const files = new Map<string, Buffer>()
            zip.on("entry", entry => {
                zip.openReadStream(entry, (streamError, stream) => {
                    if (streamError || !stream) return reject(streamError)
                    const chunks: Buffer[] = []
                    stream.on("data", chunk => chunks.push(chunk))
                    stream.on("end", () => {
                        files.set(entry.fileName, Buffer.concat(chunks))
                        zip.readEntry()
                    })
                })
            })
            zip.on("end", () => resolve(files))
            zip.readEntry()
        })
    })
}

describe("deactivation and reactivation", () => {
    it("hides the account, then restores it through the verified restricted context", async () => {
        const member = await registerActiveMember(app.base)
        const other = await registerActiveMember(app.base)
        expect((await other.client.get(`/api/users/${member.userId}`)).status).toBe(200)
        const wrongConfirm = await member.client.post("/api/account/deactivate", { confirm: "yes" })
        expect(wrongConfirm.status).toBe(400)
        const deactivated = await member.client.post("/api/account/deactivate", { confirm: "DEACTIVATE" })
        expect(deactivated.body.data).toEqual({ lifecycle: "DEACTIVATED" })
        expect((await member.client.get("/api/auth/me")).body.data.state).toBe("ANONYMOUS")
        expect((await other.client.get(`/api/users/${member.userId}`)).status).toBe(404)
        const { client, view } = await restrictedLogin(member)
        expect(view).toMatchObject({ state: "RESTRICTED", next: "REACTIVATE" })
        const reactivated = await client.post("/api/account/reactivate", {})
        expect(reactivated.status).toBe(200)
        expect(reactivated.body.data).toMatchObject({ state: "MEMBER", account: { lifecycle: "ACTIVE" } })
        expect((await other.client.get(`/api/users/${member.userId}`)).status).toBe(200)
        const user = await db().user.findUniqueOrThrow({ where: { id: member.userId }, select: { identityKey: true } })
        const journal = await db().privacyJournal.findMany({ where: { scopeKey: `account:${user.identityKey}` }, orderBy: { seq: "asc" } })
        expect(journal.map(entry => (entry.payload as { lifecycle: string }).lifecycle)).toEqual(["DEACTIVATED", "ACTIVE"])
    })
})

describe("deletion", () => {
    it("requests deletion with a 14-day grace period and cancels it", async () => {
        const member = await registerActiveMember(app.base)
        const requested = await member.client.post("/api/account/deletion", { confirm: "DELETE" })
        expect(requested.status).toBe(202)
        const graceEndsAt = new Date(requested.body.data.graceEndsAt).getTime()
        expect(graceEndsAt - Date.now()).toBeGreaterThan(13.9 * 86_400_000)
        const { client, view } = await restrictedLogin(member)
        expect(view).toMatchObject({ state: "RESTRICTED", next: "CANCEL_DELETION", accountStatus: { lifecycle: "DELETION_PENDING" } })
        expect(view.accountStatus.deletionGraceEndsAt).toBe(requested.body.data.graceEndsAt)
        const canceled = await client.post("/api/account/deletion/cancel", {})
        expect(canceled.body.data).toEqual({ lifecycle: "ACTIVE" })
        const me = await client.get("/api/auth/me")
        expect(me.body.data.state).toBe("MEMBER")
        const job = await db().maintenanceJob.findFirstOrThrow({ where: { kind: "FINALIZE_DELETION" }, orderBy: { createdAt: "desc" } })
        expect(job.state).toBe("CANCELED")
    })

    it("purges the account after the grace period in the ordered steps (D-13)", async () => {
        const member = await registerActiveMember(app.base)
        const friend = await registerActiveMember(app.base)
        const form = new FormData()
        form.append("purpose", "POST")
        form.append("file", new Blob([new Uint8Array(await sharp({ create: { width: 64, height: 64, channels: 3, background: "#245b4c" } }).png().toBuffer())], { type: "image/png" }))
        const staged = await member.client.request("POST", "/api/uploads", { body: form, idempotencyKey: randomUUID() })
        const post = await member.client.post("/api/posts", { content: "goodbye", imageAssetId: staged.body.data.id, imageAltText: "square" }, { idempotencyKey: randomUUID() })
        await friend.client.post("/api/likes", { postId: post.body.data.id })
        await friend.client.post("/api/follows", { targetId: member.userId })
        const user = await db().user.findUniqueOrThrow({ where: { id: member.userId }, select: { identityKey: true } })
        await member.client.post("/api/account/deletion", { confirm: "DELETE" })
        await db().$executeRaw`UPDATE "AccountDeletion" SET "graceEndsAt" = now() - interval '1 second', "requestedAt" = now() - interval '15 days' WHERE "userIdentityKey" = ${user.identityKey}::uuid`
        await db().$executeRaw`UPDATE "MaintenanceJob" SET "runAfter" = now() WHERE kind = 'FINALIZE_DELETION'`
        await runPendingJobs()
        expect(await db().user.findUnique({ where: { id: member.userId } })).toBeNull()
        expect(await db().post.count({ where: { id: post.body.data.id } })).toBe(0)
        expect((await db().mediaAsset.findUniqueOrThrow({ where: { id: staged.body.data.id } })).state).toBe("DELETED")
        const deletion = await db().accountDeletion.findFirstOrThrow({ where: { userIdentityKey: user.identityKey } })
        expect(deletion.state).toBe("COMPLETED")
        const journal = await db().privacyJournal.findMany({ where: { scopeKey: `account:${user.identityKey}` }, orderBy: { seq: "desc" }, take: 1 })
        expect(journal[0].payload).toMatchObject({ purged: true, by: "system" })
        expect((await friend.client.get(`/api/users/${member.userId}`)).status).toBe(404)
    })
})

describe("exports (D-14)", () => {
    const schema = JSON.parse(readFileSync(new URL("../../design/api/export-manifest.schema.json", import.meta.url), "utf8"))
    const ajv = new Ajv2020({ strict: false })
    addFormats(ajv)
    const validateManifest = ajv.compile(schema)

    it("builds a ZIP whose manifest and files match the export schema", async () => {
        const member = await registerActiveMember(app.base)
        const friend = await registerActiveMember(app.base)
        await member.client.post("/api/posts", { content: "exported words" }, { idempotencyKey: randomUUID() })
        await member.client.post("/api/follows", { targetId: friend.userId })
        const requested = await member.client.post("/api/account/exports", {})
        expect(requested.status).toBe(202)
        expect(requested.body.data.state).toBe("QUEUED")
        const repeat = await member.client.post("/api/account/exports", {})
        expect(repeat.status).toBe(200)
        expect(repeat.body.data.id).toBe(requested.body.data.id)
        const pending = await member.client.get(`/api/account/exports/${requested.body.data.id}/download`)
        expect(pending.body.error.code).toBe("OPERATION_PENDING")
        await runPendingJobs()
        const status = await member.client.get(`/api/account/exports/${requested.body.data.id}`)
        expect(status.body.data).toMatchObject({ state: "READY", errorCode: null })
        expect((await friend.client.get(`/api/account/exports/${requested.body.data.id}`)).status).toBe(404)
        const response = await fetch(`${app.base}/api/account/exports/${requested.body.data.id}/download`, {
            headers: { cookie: [...member.client.cookies].map(([name, value]) => `${name}=${value}`).join("; ") }
        })
        expect(response.status).toBe(200)
        expect(response.headers.get("content-type")).toBe("application/zip")
        expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="mingrove-export-\d{4}-\d{2}-\d{2}\.zip"$/)
        const files = await unzip(Buffer.from(await response.arrayBuffer()))
        const manifest = JSON.parse(files.get("manifest.json")!.toString("utf8"))
        expect(validateManifest(manifest), JSON.stringify(validateManifest.errors)).toBe(true)
        for (const file of manifest.files) {
            const body = files.get(file.path)!
            expect(createHash("sha256").update(body).digest("hex")).toBe(file.sha256)
            if (file.schema) {
                const validate = ajv.compile({ $ref: `${schema.$id}#/$defs/${file.schema}` })
                expect(validate(JSON.parse(body.toString("utf8"))), `${file.path}: ${JSON.stringify(validate.errors)}`).toBe(true)
            }
        }
        const relationships = JSON.parse(files.get("relationships.json")!.toString("utf8"))
        expect(relationships.following[0].member).toEqual({ id: friend.userId, username: friend.username })
        expect(files.get("account.json")!.toString()).not.toContain("passwordHash")
        await runPendingJobs()
    })

    it("cancels an export when the credentials changed after the request", async () => {
        const member = await registerActiveMember(app.base)
        const requested = await member.client.post("/api/account/exports", {})
        await db().user.update({ where: { id: member.userId }, data: { authVersion: { increment: 1 } } })
        await runPendingJobs()
        expect((await db().accountExport.findUniqueOrThrow({ where: { id: requested.body.data.id } })).state).toBe("CANCELED")
    })

    it("lets a suspended member use the verified privacy context for an export", async () => {
        const member = await registerActiveMember(app.base)
        await db().user.update({ where: { id: member.userId }, data: { moderation: "SUSPENDED", suspendedAt: new Date(), authVersion: { increment: 1 } } })
        const { client, view } = await restrictedLogin(member)
        expect(view).toMatchObject({ state: "RESTRICTED", next: "PRIVACY_STATUS", accountStatus: { moderation: "SUSPENDED" } })
        const requested = await client.post("/api/account/exports", {})
        expect(requested.status).toBe(202)
        const listed = await client.get("/api/account/exports")
        expect(listed.body.data.items[0].id).toBe(requested.body.data.id)
        expect((await client.get("/api/posts?scope=following")).status).toBe(403)
    })
})
