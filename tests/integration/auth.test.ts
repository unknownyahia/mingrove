import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { db } from "../../lib/server/db/prisma"
import { outbox } from "../../lib/server/mail/mailer"
import { runPendingJobs } from "../../lib/server/worker/runner"
import { startApp } from "../helpers/app"
import { allowAnotherCode, registerActiveMember, secretFromUri, signIn, tokenFromMail, totp } from "../helpers/auth"
import { type RunningServer, TestClient } from "../helpers/http"

let app: RunningServer
beforeAll(async () => {
    app = await startApp()
})
afterAll(async () => {
    await app.close()
})

const PASSWORD = "violet canyon morning tide 7"

describe("registration and activation", () => {
    it("registers, verifies the email, enrolls the authenticator and opens a member session", async () => {
        const member = await registerActiveMember(app.base, { displayName: "Ada Grove" })
        expect(member.recoveryCodes).toHaveLength(8)
        const me = await member.client.get("/api/auth/me")
        expect(me.status).toBe(200)
        expect(me.headers.get("cache-control")).toBe("private, no-store")
        expect(me.body.data).toMatchObject({
            state: "MEMBER",
            account: { lifecycle: "ACTIVE", moderation: "CLEAR", emailVerified: true, mfaEnrolled: true, displayName: "Ada Grove", role: "MEMBER" }
        })
        expect(me.body.data.account.profile.relationship.isSelf).toBe(true)
        expect(me.body.meta.requestId).toBe(me.headers.get("x-request-id"))
        expect(JSON.stringify(me.body)).not.toContain("passwordHash")
    })

    it("refuses breached passwords and passwords built from the member's own details", async () => {
        const client = new TestClient(app.base)
        const breached = await client.post("/api/auth/register", { username: "breach_case", email: "breach@example.test", password: "123456789987654321" })
        expect(breached.status).toBe(400)
        expect(breached.body.error.code).toBe("VALIDATION_ERROR")
        expect(breached.body.error.fields.password).toMatch(/breach/i)
        const personal = await client.post("/api/auth/register", { username: "rowan_tree", email: "rowan@example.test", password: "my name is rowan_tree ok" })
        expect(personal.status).toBe(400)
        expect(personal.body.error.fields.password).toMatch(/name|handle/i)
        const short = await client.post("/api/auth/register", { username: "short_pw", email: "short@example.test", password: "only14chars!!!" })
        expect(short.body.error.fields.password).toBeDefined()
    })

    it("reports a taken handle but answers neutrally for a registered email", async () => {
        const client = new TestClient(app.base)
        const first = await client.post("/api/auth/register", { username: "taken_handle", email: "first@example.test", password: PASSWORD })
        expect(first.status).toBe(202)
        const handle = await client.post("/api/auth/register", { username: "taken_handle", email: "other@example.test", password: PASSWORD })
        expect(handle.status).toBe(409)
        expect(handle.body.error).toMatchObject({ code: "CONFLICT", fields: { username: expect.any(String) } })
        const email = await client.post("/api/auth/register", { username: "fresh_handle", email: "FIRST@example.test", password: PASSWORD })
        expect(email.status).toBe(202)
        expect(email.body.data).toEqual({ accepted: true })
        expect(await db().user.count({ where: { username: "fresh_handle" } })).toBe(0)
    })

    it("refuses reserved handle prefixes", async () => {
        const client = new TestClient(app.base)
        const response = await client.post("/api/auth/register", { username: "legacy_42", email: "legacy@example.test", password: PASSWORD })
        expect(response.status).toBe(400)
        expect(response.body.error.fields.username).toMatch(/reserved/)
    })

    it("needs the trusted origin and the application header on pre-authentication posts", async () => {
        const client = new TestClient(app.base)
        const foreign = await client.post("/api/auth/login", { email: "a@example.test", password: "x" }, { origin: "https://evil.example" })
        expect(foreign.status).toBe(400)
        expect(foreign.body.error.code).toBe("VALIDATION_ERROR")
        const missing = await client.post("/api/auth/login", { email: "a@example.test", password: "x" }, { requestedWith: null })
        expect(missing.status).toBe(400)
    })

    it("verifies an email link once", async () => {
        const client = new TestClient(app.base)
        await client.post("/api/auth/register", { username: "once_only", email: "once@example.test", password: PASSWORD })
        await runPendingJobs()
        const token = tokenFromMail("once@example.test", "Confirm")
        expect((await client.post("/api/auth/verify-email", { token })).status).toBe(200)
        const again = await client.post("/api/auth/verify-email", { token })
        expect(again.status).toBe(400)
        expect(again.body.error.code).toBe("TOKEN_INVALID")
    })
})

describe("sign-in", () => {
    it("gives the same answer for an unknown email and a wrong password", async () => {
        const member = await registerActiveMember(app.base)
        const client = new TestClient(app.base)
        const unknown = await client.post("/api/auth/login", { email: "nobody@example.test", password: PASSWORD })
        const wrong = await client.post("/api/auth/login", { email: member.email, password: "not the password at all" })
        expect(unknown.status).toBe(401)
        expect(wrong.status).toBe(401)
        expect(unknown.body.error).toEqual(wrong.body.error)
    })

    it("limits failed passwords per account (D-02)", async () => {
        const member = await registerActiveMember(app.base)
        const client = new TestClient(app.base)
        for (let i = 0; i < 5; i++) {
            const response = await client.post("/api/auth/login", { email: member.email, password: `wrong password number ${i}` })
            expect(response.status).toBe(401)
        }
        const limited = await client.post("/api/auth/login", { email: member.email, password: member.password })
        expect(limited.status).toBe(429)
        expect(limited.body.error.code).toBe("RATE_LIMITED")
        expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0)
    }, 60_000)

    it("signs in with the current code and refuses a replayed code", async () => {
        const member = await registerActiveMember(app.base)
        const client = await signIn(app.base, member)
        const me = await client.get("/api/auth/me")
        expect(me.body.data.state).toBe("MEMBER")
        // The same code again (same time step) is refused.
        const second = new TestClient(app.base)
        const login = await second.post("/api/auth/login", { email: member.email, password: member.password })
        second.csrf = login.body.data.csrfToken
        const replay = await second.post("/api/auth/mfa/challenge", { code: totp(member.secret) })
        expect(replay.status).toBe(401)
        expect(replay.body.error.code).toBe("INVALID_CREDENTIALS")
    })

    it("consumes a challenge after five wrong codes (D-02)", async () => {
        const member = await registerActiveMember(app.base)
        const client = new TestClient(app.base)
        const login = await client.post("/api/auth/login", { email: member.email, password: member.password })
        client.csrf = login.body.data.csrfToken
        const wrong = totp(member.secret) === "000000" ? "111111" : "000000"
        for (let i = 0; i < 5; i++) {
            const response = await client.post("/api/auth/mfa/challenge", { code: wrong })
            expect(response.body.error.code).toBe("INVALID_CREDENTIALS")
        }
        await allowAnotherCode(member.userId)
        const after = await client.post("/api/auth/mfa/challenge", { code: totp(member.secret) })
        expect(after.status).toBe(401)
        expect(after.body.error.code).toBe("SESSION_EXPIRED")
    })

    it("accepts each recovery code once", async () => {
        const member = await registerActiveMember(app.base)
        const use = async () => {
            const client = new TestClient(app.base)
            const login = await client.post("/api/auth/login", { email: member.email, password: member.password })
            client.csrf = login.body.data.csrfToken
            return client.post("/api/auth/mfa/recovery", { recoveryCode: member.recoveryCodes[0].toLowerCase() })
        }
        const first = await use()
        expect(first.status).toBe(200)
        expect(first.body.data.state).toBe("MEMBER")
        const second = await use()
        expect(second.status).toBe(401)
    })

    it("routes a deactivated account to a restricted reactivation context", async () => {
        const member = await registerActiveMember(app.base)
        await db().user.update({ where: { id: member.userId }, data: { lifecycle: "DEACTIVATED", deactivatedAt: new Date() } })
        const client = new TestClient(app.base)
        const login = await client.post("/api/auth/login", { email: member.email, password: member.password })
        expect(login.body.data).toMatchObject({ state: "CHALLENGE", next: "VERIFY_FACTOR" })
        client.csrf = login.body.data.csrfToken
        await allowAnotherCode(member.userId)
        const verified = await client.post("/api/auth/mfa/challenge", { code: totp(member.secret) })
        expect(verified.body.data).toMatchObject({ state: "RESTRICTED", next: "REACTIVATE", accountStatus: { lifecycle: "DEACTIVATED" } })
        // A restricted context is not a member session.
        client.csrf = verified.body.data.csrfToken
        const feed = await client.get("/api/auth/sessions")
        expect(feed.status).toBe(403)
        expect(feed.body.error.code).toBe("ACCOUNT_RESTRICTED")
    })
})

describe("sessions and fresh authentication", () => {
    it("lists sessions, revokes one and logs out", async () => {
        const member = await registerActiveMember(app.base)
        const other = await signIn(app.base, member)
        const list = await member.client.get("/api/auth/sessions")
        expect(list.body.data.items).toHaveLength(2)
        const current = list.body.data.items.find((item: { isCurrent: boolean }) => item.isCurrent)
        const otherSession = list.body.data.items.find((item: { isCurrent: boolean }) => !item.isCurrent)
        expect(current).toBeDefined()
        const revoked = await member.client.delete(`/api/auth/sessions/${otherSession.id}`)
        expect(revoked.status).toBe(200)
        const stale = await other.get("/api/auth/sessions")
        expect(stale.status).toBe(401)
        expect(stale.body.error.code).toBe("SESSION_EXPIRED")
        const logout = await member.client.post("/api/auth/logout", {})
        expect(logout.status).toBe(200)
        expect(member.client.cookies.size).toBe(0)
        expect((await member.client.get("/api/auth/me")).body.data.state).toBe("ANONYMOUS")
    })

    it("requires the CSRF value bound to the session", async () => {
        const member = await registerActiveMember(app.base)
        const missing = await member.client.post("/api/auth/logout", {}, { csrf: false })
        expect(missing.status).toBe(403)
        expect(missing.body.error.code).toBe("CSRF_INVALID")
        const foreign = await member.client.post("/api/auth/logout", {}, { origin: "https://evil.example" })
        expect(foreign.status).toBe(403)
    })

    it("requires recent authentication and restores it through reauthentication", async () => {
        const member = await registerActiveMember(app.base)
        await db().session.updateMany({ where: { userId: member.userId }, data: { authenticatedAt: new Date(Date.now() - 10 * 60_000) } })
        const stale = await member.client.post("/api/auth/logout-all", {})
        expect(stale.status).toBe(403)
        expect(stale.body.error.code).toBe("REAUTH_REQUIRED")
        const reauth = await member.client.post("/api/auth/reauth", { currentPassword: member.password })
        expect(reauth.status).toBe(200)
        expect(reauth.body.data.pendingReauth).toMatchObject({ next: "VERIFY_FACTOR" })
        const challengeCsrf = reauth.body.data.pendingReauth.csrfToken
        const me = await member.client.get("/api/auth/me")
        expect(me.body.data.pendingReauth.csrfToken).toBe(challengeCsrf)
        await allowAnotherCode(member.userId)
        const verified = await member.client.post("/api/auth/mfa/challenge", { code: totp(member.secret) }, { csrf: challengeCsrf })
        expect(verified.status).toBe(200)
        expect(verified.body.data.state).toBe("MEMBER")
        member.client.csrf = verified.body.data.csrfToken
        const all = await member.client.post("/api/auth/logout-all", {})
        expect(all.status).toBe(200)
    })

    it("changes the password, revokes other sessions and journals the change", async () => {
        const member = await registerActiveMember(app.base)
        const other = await signIn(app.base, member)
        const changed = await member.client.post("/api/auth/change-password", { currentPassword: member.password, newPassword: "a completely new long passphrase" })
        expect(changed.status).toBe(200)
        member.client.csrf = changed.body.data.csrfToken
        expect((await member.client.get("/api/auth/sessions")).status).toBe(200)
        expect((await other.get("/api/auth/sessions")).status).toBe(401)
        const user = await db().user.findUniqueOrThrow({ where: { id: member.userId }, select: { identityKey: true } })
        const journal = await db().privacyJournal.findMany({ where: { scopeKey: `credentials:${user.identityKey}` } })
        expect(journal.map(entry => (entry.payload as { reason: string }).reason)).toContain("PASSWORD_CHANGED")
    })

    it("resets a forgotten password, keeps the authenticator and signs out everywhere", async () => {
        const member = await registerActiveMember(app.base)
        const client = new TestClient(app.base)
        expect((await client.post("/api/auth/forgot-password", { email: member.email })).status).toBe(202)
        expect((await client.post("/api/auth/forgot-password", { email: "missing@example.test" })).status).toBe(202)
        await runPendingJobs()
        const token = tokenFromMail(member.email, "Reset")
        const reset = await client.post("/api/auth/reset-password", { token, newPassword: "another fresh long passphrase" })
        expect(reset.status).toBe(200)
        expect((await member.client.get("/api/auth/sessions")).status).toBe(401)
        const relogin = await client.post("/api/auth/login", { email: member.email, password: "another fresh long passphrase" })
        expect(relogin.body.data).toMatchObject({ state: "CHALLENGE", next: "VERIFY_FACTOR" })
    })
})

describe("lost-factor recovery (D-03)", () => {
    it("waits 72 hours, then removes the factor so the next sign-in enrolls again", async () => {
        const member = await registerActiveMember(app.base)
        const client = new TestClient(app.base)
        const login = await client.post("/api/auth/login", { email: member.email, password: member.password })
        client.csrf = login.body.data.csrfToken
        const started = await client.post("/api/auth/mfa/lost", {})
        expect(started.status).toBe(202)
        const notBefore = new Date(started.body.data.notBefore)
        expect(notBefore.getTime() - Date.now()).toBeGreaterThan(71 * 3600_000)
        const repeat = await client.post("/api/auth/mfa/lost", {})
        expect(repeat.body.data.notBefore).toBe(started.body.data.notBefore)
        await runPendingJobs()
        const token = tokenFromMail(member.email, "recovery started")
        const early = await new TestClient(app.base).post("/api/auth/recover-factor", { token, password: member.password })
        expect(early.status).toBe(409)
        expect(early.body.error.message).toContain(started.body.data.notBefore)
        await db().$executeRaw`UPDATE "AccountToken" SET "notBefore" = now() - interval '1 minute' WHERE "userId" = ${member.userId} AND purpose = 'RECOVER_FACTOR'`
        const done = await new TestClient(app.base).post("/api/auth/recover-factor", { token, password: member.password })
        expect(done.status).toBe(200)
        expect(await db().mfaEnrollment.count({ where: { userId: member.userId, state: "ACTIVE" } })).toBe(0)
        const again = await new TestClient(app.base).post("/api/auth/login", { email: member.email, password: member.password })
        expect(again.body.data).toMatchObject({ state: "CHALLENGE", next: "ENROLL_MFA" })
        await runPendingJobs()
        expect(outbox().some(mail => mail.to === member.email && mail.subject.includes("authenticator was reset"))).toBe(true)
    })

    it("is cancelled by a normal sign-in", async () => {
        const member = await registerActiveMember(app.base)
        const client = new TestClient(app.base)
        const login = await client.post("/api/auth/login", { email: member.email, password: member.password })
        client.csrf = login.body.data.csrfToken
        await client.post("/api/auth/mfa/lost", {})
        await runPendingJobs()
        const token = tokenFromMail(member.email, "recovery started")
        await signIn(app.base, member)
        await db().$executeRaw`UPDATE "AccountToken" SET "notBefore" = now() - interval '1 minute' WHERE "userId" = ${member.userId} AND purpose = 'RECOVER_FACTOR'`
        const attempt = await new TestClient(app.base).post("/api/auth/recover-factor", { token, password: member.password })
        expect(attempt.status).toBe(400)
        expect(attempt.body.error.code).toBe("TOKEN_INVALID")
    })
})

describe("re-enrollment", () => {
    it("replaces the authenticator with fresh authentication and journals it", async () => {
        const member = await registerActiveMember(app.base)
        const enroll = await member.client.post("/api/auth/mfa/enroll", {})
        expect(enroll.status).toBe(201)
        const secret = secretFromUri(enroll.body.data.provisioningUri)
        const confirm = await member.client.post("/api/auth/mfa/confirm", { enrollmentId: enroll.body.data.enrollmentId, code: totp(secret) })
        expect(confirm.status).toBe(200)
        expect(confirm.body.data.auth.state).toBe("MEMBER")
        expect(confirm.body.data.recoveryCodes).toHaveLength(8)
        const user = await db().user.findUniqueOrThrow({ where: { id: member.userId }, select: { identityKey: true } })
        const journal = await db().privacyJournal.findMany({ where: { scopeKey: `credentials:${user.identityKey}` } })
        expect(journal.map(entry => (entry.payload as { reason: string }).reason)).toContain("MFA_REENROLLED")
    })
})
