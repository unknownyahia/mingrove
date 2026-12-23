import { generateSync } from "otplib"
import { db } from "../../lib/server/db/prisma"
import { outbox } from "../../lib/server/mail/mailer"
import { runPendingJobs } from "../../lib/server/worker/runner"
import { TestClient } from "./http"

// Helpers for walking the real authentication flows through the API.

export function tokenFromMail(to: string, subjectIncludes?: string): string {
    const message = [...outbox()].reverse().find(item => item.to === to && (!subjectIncludes || item.subject.includes(subjectIncludes)))
    if (!message) throw new Error(`No email for ${to}${subjectIncludes ? ` (${subjectIncludes})` : ""}`)
    const match = /#token=([A-Za-z0-9_-]{43})/.exec(message.text)
    if (!match) throw new Error("No token link in the email")
    return match[1]
}

export function secretFromUri(uri: string): string {
    const secret = new URL(uri).searchParams.get("secret")
    if (!secret) throw new Error("No secret in the provisioning URI")
    return secret
}

export function totp(secret: string, epoch = Math.floor(Date.now() / 1000)) {
    return generateSync({ secret, epoch })
}

// The replay guard refuses a second code in the same 30-second step; tests
// that sign in right after enrolling step the stored value back by one.
export async function allowAnotherCode(userId: number) {
    await db().$executeRaw`UPDATE "MfaEnrollment" SET "lastAcceptedStep" = "lastAcceptedStep" - 1 WHERE "userId" = ${userId} AND state = 'ACTIVE'`
}

export interface ActiveMember {
    client: TestClient
    userId: number
    email: string
    username: string
    password: string
    secret: string
    recoveryCodes: string[]
}

let counter = 0

export async function registerActiveMember(base: string, overrides: { username?: string; email?: string; password?: string; displayName?: string } = {}): Promise<ActiveMember> {
    counter++
    const suffix = `${process.pid % 10000}_${counter}_${Math.floor(Math.random() * 1e5)}`
    const username = overrides.username ?? `u_${suffix}`.slice(0, 30)
    const email = overrides.email ?? `${username}@example.test`
    const password = overrides.password ?? "violet canyon morning tide 7"
    const client = new TestClient(base)
    const registered = await client.post("/api/auth/register", { username, email, password, ...(overrides.displayName ? { displayName: overrides.displayName } : {}) })
    if (registered.status !== 202) throw new Error(`register: ${registered.status} ${registered.text}`)
    await runPendingJobs()
    const verified = await client.post("/api/auth/verify-email", { token: tokenFromMail(email, "Confirm") })
    if (verified.status !== 200) throw new Error(`verify: ${verified.status} ${verified.text}`)
    const login = await client.post("/api/auth/login", { email, password })
    if (login.body?.data?.next !== "ENROLL_MFA") throw new Error(`login: ${login.status} ${login.text}`)
    client.csrf = login.body.data.csrfToken
    const enroll = await client.post("/api/auth/mfa/enroll", {})
    if (enroll.status !== 201) throw new Error(`enroll: ${enroll.status} ${enroll.text}`)
    const secret = secretFromUri(enroll.body.data.provisioningUri)
    const confirm = await client.post("/api/auth/mfa/confirm", { enrollmentId: enroll.body.data.enrollmentId, code: totp(secret) })
    if (confirm.status !== 200) throw new Error(`confirm: ${confirm.status} ${confirm.text}`)
    client.csrf = confirm.body.data.auth.csrfToken
    const user = await db().user.findUniqueOrThrow({ where: { email }, select: { id: true } })
    return { client, userId: user.id, email, username, password, secret, recoveryCodes: confirm.body.data.recoveryCodes }
}

// Signs in again with password and TOTP; returns a fresh client.
export async function signIn(base: string, member: Pick<ActiveMember, "email" | "password" | "secret" | "userId">): Promise<TestClient> {
    const client = new TestClient(base)
    const login = await client.post("/api/auth/login", { email: member.email, password: member.password })
    if (login.status !== 200) throw new Error(`login: ${login.status} ${login.text}`)
    client.csrf = login.body.data.csrfToken
    await allowAnotherCode(member.userId)
    const verified = await client.post("/api/auth/mfa/challenge", { code: totp(member.secret) })
    if (verified.status !== 200) throw new Error(`factor: ${verified.status} ${verified.text}`)
    client.csrf = verified.body.data.csrfToken
    return client
}
