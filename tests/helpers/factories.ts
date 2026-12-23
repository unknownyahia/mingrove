import { hashPassword } from "../../lib/server/auth/password"
import { createSession } from "../../lib/server/auth/sessions"
import { db } from "../../lib/server/db/prisma"
import { withTransaction } from "../../lib/server/db/transaction"
import { TestClient } from "./http"

// Direct database factories for tests that need a member without walking the
// whole sign-up flow. Flow tests use the real API instead.

export const TEST_PASSWORD = "quiet harbor lantern forty two"

let passwordHash: Promise<string> | null = null
export function testPasswordHash() {
    passwordHash ??= hashPassword(TEST_PASSWORD)
    return passwordHash
}

let counter = 0
const run = Math.floor(Math.random() * 1e6).toString(36)

export interface UserOverrides {
    username?: string
    displayName?: string
    email?: string
    bio?: string
    role?: "MEMBER" | "MODERATOR" | "ADMIN"
    lifecycle?: "PENDING_EMAIL" | "PENDING_MFA" | "ACTIVE" | "DEACTIVATED" | "DELETION_PENDING"
    moderation?: "CLEAR" | "SUSPENDED"
    passwordHash?: string
    createdAt?: Date
}

export async function createUser(overrides: UserOverrides = {}) {
    counter++
    const username = overrides.username ?? `m${run}_${counter}`.slice(0, 30)
    const lifecycle = overrides.lifecycle ?? "ACTIVE"
    const moderation = overrides.moderation ?? "CLEAR"
    return db().user.create({
        data: {
            username,
            displayName: overrides.displayName ?? `Member ${counter}`,
            email: overrides.email ?? `${username}@example.test`,
            bio: overrides.bio ?? "",
            passwordHash: overrides.passwordHash ?? (await testPasswordHash()),
            role: overrides.role ?? "MEMBER",
            lifecycle,
            moderation,
            suspendedAt: moderation === "SUSPENDED" ? new Date() : null,
            emailVerifiedAt: lifecycle === "PENDING_EMAIL" ? null : new Date(),
            ...(overrides.createdAt ? { createdAt: overrides.createdAt } : {})
        }
    })
}

export async function createSessionFor(user: { id: number; role: string; authVersion: number }, options: { authenticatedAt?: Date } = {}) {
    const session = await withTransaction(tx => createSession(tx, user, options))
    if (options.authenticatedAt) {
        // Session times come from the database clock; tests backdate explicitly.
        await db().session.update({ where: { id: session.id }, data: { authenticatedAt: options.authenticatedAt, lastSeenAt: new Date() } })
    }
    return session
}

export async function signedIn(base: string, overrides: UserOverrides = {}, options: { authenticatedAt?: Date } = {}) {
    const user = await createUser(overrides)
    const session = await createSessionFor(user, options)
    const client = new TestClient(base)
    client.cookies.set("mg-session", session.token)
    await client.refreshCsrf()
    return { user, session, client }
}
