import { randomUUID } from "node:crypto"
import sharp from "sharp"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { resetConfigForTests } from "../../lib/server/config"
import { db } from "../../lib/server/db/prisma"
import { invalidateFeatureCache } from "../../lib/server/features"
import { outbox } from "../../lib/server/mail/mailer"
import { provisionAdministrator } from "../../lib/server/moderation/provision"
import { runPendingJobs } from "../../lib/server/worker/runner"
import { startApp } from "../helpers/app"
import { type ActiveMember, registerActiveMember, signIn } from "../helpers/auth"
import { type RunningServer, TestClient } from "../helpers/http"

let app: RunningServer
let admin: ActiveMember
let moderator: ActiveMember
let member: ActiveMember
let author: ActiveMember

beforeAll(async () => {
    app = await startApp()
    admin = await registerActiveMember(app.base)
    moderator = await registerActiveMember(app.base)
    member = await registerActiveMember(app.base)
    author = await registerActiveMember(app.base)
    await provisionAdministrator(admin.email)
    admin.client = await signIn(app.base, admin)
    await db().user.update({ where: { id: moderator.userId }, data: { role: "MODERATOR", authVersion: { increment: 1 } } })
    moderator.client = await signIn(app.base, moderator)
})
afterAll(async () => {
    await app.close()
})

async function post(by: ActiveMember, content: string) {
    return (await by.client.post("/api/posts", { content }, { idempotencyKey: randomUUID() })).body.data as { id: number }
}

describe("administrator bootstrap (D-15)", () => {
    it("promotes the first administrator once and audits it", async () => {
        const me = await admin.client.get("/api/auth/me")
        expect(me.body.data.account.role).toBe("ADMIN")
        await expect(provisionAdministrator(member.email)).rejects.toThrow(/already exists/)
        const audit = await admin.client.get("/api/admin/audit?action=ADMIN_BOOTSTRAP")
        expect(audit.body.data.items[0]).toMatchObject({ action: "ADMIN_BOOTSTRAP", actor: { label: "System" } })
    })
})

describe("reports", () => {
    it("files one open report per target and can block in the same step", async () => {
        const target = await post(author, "questionable words")
        const first = await member.client.post("/api/reports", { targetKind: "POST", targetId: target.id, reason: "SPAM", explanation: "ads" })
        expect(first.status).toBe(201)
        expect(first.body.data.state).toBe("PENDING")
        const again = await member.client.post("/api/reports", { targetKind: "POST", targetId: target.id, reason: "OTHER" })
        expect(again.status).toBe(200)
        expect(again.body.data.reportId).toBe(first.body.data.reportId)
        const withBlock = await member.client.post("/api/reports", { targetKind: "USER", targetId: author.userId, reason: "HARASSMENT", blockTarget: true })
        expect(withBlock.status).toBe(201)
        expect((await member.client.get(`/api/posts/${target.id}`)).status).toBe(404)
        const self = await member.client.post("/api/reports", { targetKind: "USER", targetId: member.userId, reason: "OTHER" })
        expect(self.status).toBe(404)
        await member.client.delete(`/api/blocks?targetId=${author.userId}`)
    })

    it("lets staff review the queue with a concurrency stamp", async () => {
        const denied = await member.client.get("/api/admin/reports")
        expect(denied.status).toBe(403)
        expect(denied.body.error.code).toBe("FORBIDDEN")
        const queue = await moderator.client.get("/api/admin/reports?state=PENDING")
        expect(queue.status).toBe(200)
        const report = queue.body.data.items.find((item: { targetKind: string }) => item.targetKind === "POST")
        expect(report).toMatchObject({ reason: "SPAM", target: { available: true, excerpt: "questionable words" }, capabilities: { canHideTarget: true } })
        expect(JSON.stringify(report)).not.toContain("@example.test")
        const resolved = await moderator.client.patch(`/api/admin/reports/${report.id}`, { state: "RESOLVED", resolutionNote: "Hidden", expectedUpdatedAt: report.updatedAt })
        expect(resolved.status).toBe(200)
        expect(resolved.body.data).toMatchObject({ state: "RESOLVED", reviewer: { label: expect.any(String) } })
        const stale = await moderator.client.patch(`/api/admin/reports/${report.id}`, { state: "DISMISSED", resolutionNote: "Duplicate", expectedUpdatedAt: report.updatedAt })
        expect(stale.body.error.code).toBe("STALE_VERSION")
    })

    it("needs a note to resolve or dismiss, and keeps it in the audit log (D-37)", async () => {
        const target = await post(author, "a post someone reported")
        const filed = await member.client.post("/api/reports", { targetKind: "POST", targetId: target.id, reason: "OTHER" })
        const report = (await moderator.client.get(`/api/admin/reports/${filed.body.data.reportId}`)).body.data
        for (const resolutionNote of [undefined, "", "   "]) {
            const refused = await moderator.client.patch(`/api/admin/reports/${report.id}`, { state: "DISMISSED", expectedUpdatedAt: report.updatedAt, ...(resolutionNote === undefined ? {} : { resolutionNote }) })
            expect(refused.status).toBe(400)
            expect(refused.body.error).toMatchObject({ code: "VALIDATION_ERROR", fields: { resolutionNote: expect.any(String) } })
        }
        const taken = await moderator.client.patch(`/api/admin/reports/${report.id}`, { state: "IN_REVIEW", expectedUpdatedAt: report.updatedAt })
        expect(taken.status).toBe(200)
        const dismissed = await moderator.client.patch(`/api/admin/reports/${report.id}`, { state: "DISMISSED", resolutionNote: "Within the rules.", expectedUpdatedAt: taken.body.data.updatedAt })
        expect(dismissed.body.data).toMatchObject({ state: "DISMISSED", resolutionNote: "Within the rules." })
        const audit = await db().moderationAction.findFirstOrThrow({ where: { reportId: report.id }, orderBy: { createdAt: "desc" } })
        expect(audit.reason).toBe("Within the rules.")
    })
})

describe("content moderation", () => {
    it("hides and restores a post with an audited, journaled, idempotent action", async () => {
        const target = await post(author, "to hide")
        const key = randomUUID()
        const hidden = await moderator.client.post("/api/admin/moderation/actions", { targetKind: "POST", targetId: target.id, action: "HIDE", reason: "Spam" }, { idempotencyKey: key })
        expect(hidden.status).toBe(200)
        expect(hidden.body.data.moderation).toBe("HIDDEN")
        const replay = await moderator.client.post("/api/admin/moderation/actions", { targetKind: "POST", targetId: target.id, action: "HIDE", reason: "Spam" }, { idempotencyKey: key })
        expect(replay.body.data.actionId).toBe(hidden.body.data.actionId)
        expect((await member.client.get(`/api/posts/${target.id}`)).status).toBe(404)
        const resource = await db().post.findUniqueOrThrow({ where: { id: target.id }, select: { resourceKey: true } })
        const journal = await db().privacyJournal.findMany({ where: { scopeKey: `post:${resource.resourceKey}` } })
        expect(journal[0].payload).toEqual({ state: "HIDDEN", by: "staff", actionId: hidden.body.data.actionId })
        const restored = await moderator.client.post("/api/admin/moderation/actions", { targetKind: "POST", targetId: target.id, action: "RESTORE", reason: "Appeal" }, { idempotencyKey: randomUUID() })
        expect(restored.body.data.moderation).toBe("VISIBLE")
        expect((await member.client.get(`/api/posts/${target.id}`)).status).toBe(200)
    })

    it("needs recent authentication for staff mutations", async () => {
        await db().session.updateMany({ where: { userId: moderator.userId }, data: { authenticatedAt: new Date(Date.now() - 6 * 60_000) } })
        const stale = await moderator.client.post("/api/admin/moderation/actions", { targetKind: "POST", targetId: 1, action: "HIDE", reason: "x" }, { idempotencyKey: randomUUID() })
        expect(stale.body.error.code).toBe("REAUTH_REQUIRED")
        moderator.client = await signIn(app.base, moderator)
    })
})

describe("moderation notices (D-36)", () => {
    const mailTo = (email: string) => outbox().filter(message => message.to === email)
    // Earlier tests queue notices too; send them first so each test counts its own.
    beforeEach(async () => {
        await runPendingJobs()
    })

    it("emails the author what was hidden or restored and why, without naming staff or reporters", async () => {
        const target = await post(author, "a post\nthat breaks   the rules")
        const filed = await member.client.post("/api/reports", { targetKind: "POST", targetId: target.id, reason: "SPAM", explanation: "reported by a neighbour" })
        const before = mailTo(author.email).length
        const hidden = await moderator.client.post("/api/admin/moderation/actions", { targetKind: "POST", targetId: target.id, action: "HIDE", reason: "Advertising is not allowed.", reportId: filed.body.data.reportId }, { idempotencyKey: randomUUID() })
        expect(hidden.status).toBe(200)
        await runPendingJobs()
        const notices = mailTo(author.email).slice(before)
        expect(notices).toHaveLength(1)
        expect(notices[0].subject).toBe("A moderator hid your post on Mingrove")
        expect(notices[0].text).toContain("Advertising is not allowed.")
        expect(notices[0].text).toContain('"a post that breaks the rules"')
        const moderatorAccount = await db().user.findUniqueOrThrow({ where: { id: moderator.userId }, select: { username: true, displayName: true } })
        const reporterAccount = await db().user.findUniqueOrThrow({ where: { id: member.userId }, select: { username: true, displayName: true } })
        for (const name of [moderatorAccount.username, moderatorAccount.displayName, reporterAccount.username, reporterAccount.displayName, "reported by a neighbour"]) {
            expect(notices[0].text).not.toContain(name)
        }

        // Hiding what is already hidden changes nothing, so it sends nothing.
        await moderator.client.post("/api/admin/moderation/actions", { targetKind: "POST", targetId: target.id, action: "HIDE", reason: "Again." }, { idempotencyKey: randomUUID() })
        await runPendingJobs()
        expect(mailTo(author.email).slice(before)).toHaveLength(1)

        await moderator.client.post("/api/admin/moderation/actions", { targetKind: "POST", targetId: target.id, action: "RESTORE", reason: "Reviewed again: it is allowed." }, { idempotencyKey: randomUUID() })
        await runPendingJobs()
        const restored = mailTo(author.email).slice(before)
        expect(restored).toHaveLength(2)
        expect(restored[1].subject).toBe("A moderator restored your post on Mingrove")
        expect(restored[1].text).toContain("Reviewed again: it is allowed.")
    })

    it("tells the author about a hidden reply, and says nothing once the content is gone", async () => {
        const parent = await post(member, "a thread")
        const reply = (await author.client.post("/api/comments", { postId: parent.id, content: "an unkind reply" }, { idempotencyKey: randomUUID() })).body.data as { id: number }
        const before = mailTo(author.email).length
        await moderator.client.post("/api/admin/moderation/actions", { targetKind: "COMMENT", targetId: reply.id, action: "HIDE", reason: "Personal attack." }, { idempotencyKey: randomUUID() })
        await runPendingJobs()
        const [notice] = mailTo(author.email).slice(before)
        expect(notice.subject).toBe("A moderator hid your reply on Mingrove")
        expect(notice.text).toContain('"an unkind reply"')

        // A notice still queued when the author deletes the post is dropped.
        const gone = await post(author, "deleted before the notice went out")
        await moderator.client.post("/api/admin/moderation/actions", { targetKind: "POST", targetId: gone.id, action: "HIDE", reason: "Spam." }, { idempotencyKey: randomUUID() })
        await db().post.delete({ where: { id: gone.id } })
        await runPendingJobs()
        expect(mailTo(author.email).slice(before)).toHaveLength(1)
    })

    it("emails a suspension and its end with the reasons; role changes send nothing", async () => {
        const target = await registerActiveMember(app.base)
        const status = await moderator.client.get(`/api/admin/users/${target.userId}`)
        const suspended = await moderator.client.patch(`/api/admin/users/${target.userId}`, { moderation: "SUSPENDED", reason: "Repeated harassment.", expectedUpdatedAt: status.body.data.updatedAt })
        await runPendingJobs()
        let notices = mailTo(target.email).filter(message => message.subject.includes("suspended"))
        expect(notices.map(message => message.subject)).toEqual(["Your Mingrove account is suspended"])
        expect(notices[0].text).toContain("Repeated harassment.")
        const cleared = await admin.client.patch(`/api/admin/users/${target.userId}`, { moderation: "CLEAR", reason: "Suspension served.", expectedUpdatedAt: suspended.body.data.updatedAt })
        await runPendingJobs()
        notices = mailTo(target.email).filter(message => message.subject.includes("suspended"))
        expect(notices.map(message => message.subject)).toEqual(["Your Mingrove account is suspended", "Your Mingrove account is no longer suspended"])
        expect(notices[1].text).toContain("Suspension served.")
        const before = mailTo(target.email).length
        await admin.client.patch(`/api/admin/users/${target.userId}`, { role: "MODERATOR", reason: "Helping out.", expectedUpdatedAt: cleared.body.data.updatedAt })
        await runPendingJobs()
        expect(mailTo(target.email).slice(before)).toEqual([])
    })
})

describe("account status", () => {
    it("suspends a member, revoking sessions, and keeps moderators away from roles", async () => {
        const target = await registerActiveMember(app.base)
        const status = await moderator.client.get(`/api/admin/users/${target.userId}`)
        expect(status.body.data).toMatchObject({ lifecycle: "ACTIVE", moderation: "CLEAR", role: "MEMBER" })
        const roleChange = await moderator.client.patch(`/api/admin/users/${target.userId}`, { role: "MODERATOR", reason: "help", expectedUpdatedAt: status.body.data.updatedAt })
        expect(roleChange.status).toBe(403)
        const suspended = await moderator.client.patch(`/api/admin/users/${target.userId}`, { moderation: "SUSPENDED", reason: "abuse", expectedUpdatedAt: status.body.data.updatedAt })
        expect(suspended.body.data.moderation).toBe("SUSPENDED")
        expect((await target.client.get("/api/auth/sessions")).status).toBe(401)
        const both = await admin.client.patch(`/api/admin/users/${target.userId}`, { moderation: "CLEAR", role: "MEMBER", reason: "x", expectedUpdatedAt: suspended.body.data.updatedAt })
        expect(both.status).toBe(400)
        const onModerator = await moderator.client.patch(`/api/admin/users/${admin.userId}`, { moderation: "SUSPENDED", reason: "x", expectedUpdatedAt: new Date().toISOString() })
        expect(onModerator.status).toBe(403)
        const self = await admin.client.patch(`/api/admin/users/${admin.userId}`, { role: "MEMBER", reason: "x", expectedUpdatedAt: new Date().toISOString() })
        expect(self.status).toBe(403)
        const cleared = await admin.client.patch(`/api/admin/users/${target.userId}`, { moderation: "CLEAR", reason: "appeal", expectedUpdatedAt: suspended.body.data.updatedAt })
        expect(cleared.body.data.moderation).toBe("CLEAR")
    })

    it("searches accounts by prefix and audits the count without the query", async () => {
        const search = await moderator.client.get(`/api/admin/users?q=${encodeURIComponent(member.username.slice(0, 6))}`)
        expect(search.status).toBe(200)
        expect(search.body.data.items.length).toBeGreaterThan(0)
        const short = await moderator.client.get("/api/admin/users?q=a")
        expect(short.status).toBe(400)
        const audit = await db().moderationAction.findFirstOrThrow({ where: { action: "ACCOUNT_LOOKUP" }, orderBy: { createdAt: "desc" } })
        expect(audit.details).toEqual({ resultCount: search.body.data.items.length })
        expect(JSON.stringify(audit)).not.toContain(member.username.slice(0, 6))
    })
})

describe("invitations and feature controls", () => {
    it("issues a one-time invitation URL and redeems it when invitations are required", async () => {
        const key = randomUUID()
        const issued = await admin.client.post("/api/admin/invites", { intendedEmail: "Invited@Example.test" }, { idempotencyKey: key })
        expect(issued.status).toBe(201)
        expect(issued.body.data.inviteUrl).toMatch(/\/register#invite=[A-Za-z0-9_-]{43}$/)
        const retry = await admin.client.post("/api/admin/invites", { intendedEmail: "Invited@Example.test" }, { idempotencyKey: key })
        expect(retry.body.data).toEqual({ inviteId: issued.body.data.inviteId, inviteUrl: null, expiresAt: issued.body.data.expiresAt })
        process.env.DEMO_INVITES_REQUIRED = "true"
        resetConfigForTests()
        try {
            const token = issued.body.data.inviteUrl.split("#invite=")[1]
            const visitor = new TestClient(app.base)
            const none = await visitor.post("/api/auth/register", { username: "no_invite", email: "noinvite@example.test", password: "a long enough passphrase here" })
            expect(none.body.error.code).toBe("INVITE_INVALID")
            const wrongEmail = await visitor.post("/api/auth/register", { username: "wrong_mail", email: "other@example.test", password: "a long enough passphrase here", inviteToken: token })
            expect(wrongEmail.body.error.code).toBe("INVITE_INVALID")
            const ok = await visitor.post("/api/auth/register", { username: "invited_one", email: "invited@example.test", password: "a long enough passphrase here", inviteToken: token })
            expect(ok.status).toBe(202)
            const reuse = await visitor.post("/api/auth/register", { username: "invited_two", email: "invited@example.test", password: "a long enough passphrase here", inviteToken: token })
            expect(reuse.body.error.code).toBe("INVITE_INVALID")
        } finally {
            delete process.env.DEMO_INVITES_REQUIRED
            resetConfigForTests()
        }
        const list = await admin.client.get("/api/admin/invites?state=USED")
        expect(list.body.data.items.map((item: { id: string }) => item.id)).toContain(issued.body.data.inviteId)
        const another = await admin.client.post("/api/admin/invites", {}, { idempotencyKey: randomUUID() })
        expect((await admin.client.delete(`/api/admin/invites/${another.body.data.inviteId}`)).body.data).toEqual({ revoked: true })
    })

    it("stops every new account while registration is paused, invited or not (P-036)", async () => {
        const issued = await admin.client.post("/api/admin/invites", {}, { idempotencyKey: randomUUID() })
        const token = issued.body.data.inviteUrl.split("#invite=")[1]
        const visitor = new TestClient(app.base)
        const password = "a long enough passphrase here"
        process.env.EMERGENCY_PAUSE_REGISTRATION = "true"
        resetConfigForTests()
        invalidateFeatureCache()
        try {
            const open = await visitor.post("/api/auth/register", { username: "paused_open", email: "paused-open@example.test", password })
            expect([open.status, open.body.error.code]).toEqual([503, "FEATURE_PAUSED"])
            const invited = await visitor.post("/api/auth/register", { username: "paused_invited", email: "paused-invited@example.test", password, inviteToken: token })
            expect([invited.status, invited.body.error.code]).toEqual([503, "FEATURE_PAUSED"])
        } finally {
            delete process.env.EMERGENCY_PAUSE_REGISTRATION
            resetConfigForTests()
            invalidateFeatureCache()
        }
        const after = await visitor.post("/api/auth/register", { username: "paused_invited", email: "paused-invited@example.test", password, inviteToken: token })
        expect(after.status).toBe(202)
    })

    it("pauses uploads from the controls page and lets the deployment flag win", async () => {
        const controls = await admin.client.get("/api/admin/controls")
        const uploads = controls.body.data.items.find((item: { key: string }) => item.key === "UPLOADS")
        expect(uploads).toMatchObject({ configuredEnabled: true, effectiveEnabled: true, reason: null })
        const paused = await admin.client.patch("/api/admin/controls", { key: "UPLOADS", enabled: false, expectedVersion: uploads.version, reason: "storage incident" })
        expect(paused.body.data).toMatchObject({ configuredEnabled: false, effectiveEnabled: false, version: uploads.version + 1 })
        const form = new FormData()
        form.append("purpose", "POST")
        form.append("file", new Blob([new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "#000" } }).png().toBuffer())], { type: "image/png" }))
        const refused = await member.client.request("POST", "/api/uploads", { body: form, idempotencyKey: randomUUID() })
        expect(refused.status).toBe(503)
        expect(refused.body.error.code).toBe("FEATURE_PAUSED")
        const stale = await admin.client.patch("/api/admin/controls", { key: "UPLOADS", enabled: true, expectedVersion: uploads.version, reason: "x" })
        expect(stale.body.error.code).toBe("STALE_VERSION")
        await admin.client.patch("/api/admin/controls", { key: "UPLOADS", enabled: true, expectedVersion: uploads.version + 1, reason: "resolved" })
        process.env.EMERGENCY_PAUSE_EXPORTS = "true"
        resetConfigForTests()
        invalidateFeatureCache()
        try {
            const exportsPaused = await member.client.post("/api/account/exports", {})
            expect(exportsPaused.body.error.code).toBe("FEATURE_PAUSED")
            const listed = await admin.client.get("/api/admin/controls")
            expect(listed.body.data.items.find((item: { key: string }) => item.key === "EXPORTS")).toMatchObject({ configuredEnabled: true, effectiveEnabled: false })
        } finally {
            delete process.env.EMERGENCY_PAUSE_EXPORTS
            resetConfigForTests()
            invalidateFeatureCache()
        }
    })

    it("revokes one member's sessions with an audit row", async () => {
        const target = await registerActiveMember(app.base)
        const revoked = await admin.client.post("/api/admin/sessions/revoke", { userId: target.userId, reason: "lost device" })
        expect(revoked.body.data.revokedCount).toBe(1)
        expect((await target.client.get("/api/auth/sessions")).status).toBe(401)
        const neither = await admin.client.post("/api/admin/sessions/revoke", { reason: "x" })
        expect(neither.status).toBe(400)
    })
})

describe("operational analytics (V2)", () => {
    it("explains every trend in plain language (P-037)", async () => {
        const trend = await admin.client.get("/api/admin/analytics?range=7&timezone=UTC")
        expect(trend.status).toBe(200)
        const definitions = Object.values(trend.body.data.definitions as Record<string, string>)
        expect(definitions.length).toBeGreaterThan(0)
        for (const definition of definitions) expect(definition).not.toMatch(/\b[A-Z]{2,}(?:_[A-Z]+)+\b|\b[DIP]-\d{2}\b/)
    })
})
