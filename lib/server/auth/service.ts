import type { ServerResponse } from "node:http"
import { getConfig } from "../config"
import { hmac, sha256 } from "../crypto"
import type { AccountLifecycle } from "../../../generated/prisma/enums"
import { db } from "../db/prisma"
import { ADVISORY, advisoryXactLock, dbNow, lockMembers, type LockedMember, type Tx, withTransaction } from "../db/transaction"
import { AppError } from "../errors"
import { enqueueJob, jobKeys } from "../jobs"
import { appendJournal, journalScope } from "../privacyJournal"
import { assertNotBlocked, recordFailure } from "../rateLimit"
import { recordActivity } from "../social/events"
import { normalizeEmail } from "../text"
import { clearChallengeCookie, clearSessionCookie, setChallengeCookie, setSessionCookie } from "./cookies"
import { csrfTokenFor } from "./csrf"
import { ENROLLMENT_TTL_MS, newEnrollmentSecret, newRecoveryCodes, openEnrollmentSecret, provisioningUri, recoveryCodeDigest, verifyTotp } from "./mfa"
import { assertAcceptablePassword, hashPassword, needsRehash, verifyPassword } from "./password"
import type { ChallengePrincipal, MemberPrincipal } from "./principal"
import {
    type ChallengePurpose, consumeUserChallenges, createChallenge, createSession, deviceLabelFrom, revokeUserSessions
} from "./sessions"
import { findToken, invalidateTokens, issueToken, lockToken, tokenUsable } from "./tokens"
import { type AuthView, challengeView, memberView } from "./view"

// AuthService (MINGROVE section 4 "Authentication state transitions" and
// section 6.1). Every state change runs in one D-01 transaction; cookies are
// written only after the transaction commits.

export interface AuthIO {
    res: ServerResponse
    userAgent?: string
}

type Outcome =
    | { kind: "session"; token: string; userId: number; expiresAt: Date; absoluteExpiresAt: Date; authenticatedAt: Date }
    | { kind: "challenge"; token: string; userId: number; purpose: ChallengePurpose; factorVerified: boolean; expiresAt: Date }

async function respond(io: AuthIO, outcome: Outcome): Promise<AuthView> {
    if (outcome.kind === "session") {
        setSessionCookie(io.res, outcome.token, outcome.absoluteExpiresAt)
        clearChallengeCookie(io.res)
        return memberView(db(), {
            userId: outcome.userId,
            csrfToken: csrfTokenFor("session", outcome.token),
            expiresAt: outcome.expiresAt,
            authenticatedAt: outcome.authenticatedAt
        })
    }
    setChallengeCookie(io.res, outcome.token, outcome.expiresAt)
    return challengeView(db(), {
        userId: outcome.userId,
        purpose: outcome.purpose,
        factorVerified: outcome.factorVerified,
        expiresAt: outcome.expiresAt,
        csrfToken: csrfTokenFor("challenge", outcome.token)
    })
}

async function lockOne(tx: Tx, userId: number): Promise<LockedMember> {
    const member = (await lockMembers(tx, [userId])).get(userId)
    if (!member) throw new AppError("SESSION_EXPIRED")
    return member
}

async function hasActiveFactor(tx: Tx, userId: number): Promise<boolean> {
    return (await tx.mfaEnrollment.count({ where: { userId, state: "ACTIVE" } })) > 0
}

// The challenge a correct password leads to, from the current account state.
async function purposeAfterPassword(tx: Tx, user: LockedMember): Promise<ChallengePurpose> {
    if (user.lifecycle === "PENDING_EMAIL" || !user.emailVerifiedAt) return "EMAIL_PENDING"
    if (!(await hasActiveFactor(tx, user.id))) return "ENROLL_MFA"
    return restrictedPurpose(user) ?? "LOGIN_MFA"
}

function restrictedPurpose(user: Pick<LockedMember, "lifecycle" | "moderation">): ChallengePurpose | null {
    if (user.lifecycle === "DELETION_PENDING") return "CANCEL_DELETION"
    if (user.moderation === "SUSPENDED") return "PRIVACY_ACCESS"
    if (user.lifecycle === "DEACTIVATED") return "REACTIVATE"
    return null
}

// After a verified second factor: a full session for an eligible account,
// otherwise a verified restricted context for its permitted own-account actions.
async function completeFactor(tx: Tx, user: LockedMember, io: AuthIO, options: { authenticatedAt?: Date } = {}): Promise<Outcome> {
    await invalidateTokens(tx, user.id, ["RECOVER_FACTOR"])
    const restricted = restrictedPurpose(user)
    if (restricted) {
        const challenge = await createChallenge(tx, user, restricted, { factorVerified: true })
        return { kind: "challenge", token: challenge.token, userId: user.id, purpose: restricted, factorVerified: true, expiresAt: challenge.expiresAt }
    }
    if (user.lifecycle !== "ACTIVE" || user.moderation !== "CLEAR" || !user.emailVerifiedAt) throw new AppError("ACCOUNT_RESTRICTED")
    await consumeUserChallenges(tx, user.id)
    const session = await createSession(tx, user, { deviceLabel: deviceLabelFrom(io.userAgent), authenticatedAt: options.authenticatedAt })
    return { kind: "session", token: session.token, userId: user.id, expiresAt: session.expiresAt, absoluteExpiresAt: session.absoluteExpiresAt, authenticatedAt: session.authenticatedAt }
}

// ---------------------------------------------------------------- register

export interface RegisterInput {
    username: string
    displayName?: string
    email: string
    password: string
    inviteToken?: string
}

export async function register(input: RegisterInput): Promise<{ accepted: true }> {
    const config = getConfig()
    const displayName = input.displayName ?? input.username
    assertAcceptablePassword(input.password, { username: input.username, displayName, email: input.email })
    if (config.DEMO_INVITES_REQUIRED && !input.inviteToken) throw new AppError("INVITE_INVALID")
    const passwordHash = await hashPassword(input.password)
    try {
        await withTransaction(async tx => {
            await advisoryXactLock(tx, ADVISORY.quotaWindow)
            const now = await dbNow(tx)
            let inviteId: string | null = null
            if (input.inviteToken) {
                const rows = await tx.$queryRaw<Array<{ id: string; intendedEmailDigest: Uint8Array | null; expiresAt: Date; consumedAt: Date | null; revokedAt: Date | null }>>`
                    SELECT id::text AS id, "intendedEmailDigest", "expiresAt", "consumedAt", "revokedAt"
                    FROM "DemoInvite" WHERE "tokenDigest" = ${sha256(input.inviteToken)} FOR UPDATE`
                const invite = rows[0]
                const emailDigest = hmac(config.INVITE_HMAC_KEY, `invite-email:${input.email}`)
                if (!invite || invite.consumedAt || invite.revokedAt || invite.expiresAt <= now
                    || (invite.intendedEmailDigest && !Buffer.from(invite.intendedEmailDigest).equals(emailDigest))) {
                    throw new AppError("INVITE_INVALID")
                }
                inviteId = invite.id
            }
            const taken = await tx.user.findUnique({ where: { username: input.username }, select: { id: true } })
            if (taken) throw new AppError("CONFLICT", { fields: { username: "This handle is taken." } })
            const existing = await tx.user.findUnique({ where: { email: input.email }, select: { id: true } })
            if (existing) return // Same neutral answer for a registered email.
            const accounts = await tx.user.count()
            if (accounts >= config.MAX_ACCOUNTS) throw new AppError("QUOTA_EXCEEDED")
            const user = await tx.user.create({
                data: { username: input.username, displayName, email: input.email, passwordHash },
                select: { id: true }
            })
            if (inviteId) {
                await tx.demoInvite.update({ where: { id: inviteId }, data: { consumedAt: now, consumedById: user.id } })
            }
            await enqueueJob(tx, { kind: "SEND_EMAIL", userId: user.id, purpose: "VERIFY_EMAIL" }, { dedupeKey: jobKeys.email("VERIFY_EMAIL", user.id) })
        })
    } catch (error) {
        const target = (error as { meta?: { target?: unknown } })?.meta?.target
        if ((error as { code?: string })?.code === "P2002") {
            if (String(target).includes("username")) throw new AppError("CONFLICT", { fields: { username: "This handle is taken." } })
            return { accepted: true }
        }
        throw error
    }
    return { accepted: true }
}

// ------------------------------------------------------------------- login

export async function login(input: { email: string; password: string }, io: AuthIO): Promise<AuthView> {
    const found = await db().user.findUnique({ where: { email: input.email }, select: { id: true, passwordHash: true } })
    const ok = await verifyPassword(found?.passwordHash, input.password)
    if (!found || !ok) throw new AppError("INVALID_CREDENTIALS")
    if (needsRehash(found.passwordHash)) {
        const rehashed = await hashPassword(input.password)
        await db().user.updateMany({ where: { id: found.id, passwordHash: found.passwordHash }, data: { passwordHash: rehashed } })
    }
    const outcome = await withTransaction(async tx => {
        const user = await lockOne(tx, found.id)
        const current = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } })
        // A password change between verification and the lock wins.
        if (current.passwordHash !== found.passwordHash && !(await verifyPassword(current.passwordHash, input.password))) {
            throw new AppError("INVALID_CREDENTIALS")
        }
        const purpose = await purposeAfterPassword(tx, user)
        const challenge = await createChallenge(tx, user, purpose)
        return { kind: "challenge", token: challenge.token, userId: user.id, purpose, factorVerified: false, expiresAt: challenge.expiresAt } as Outcome
    })
    return respond(io, outcome)
}

// ------------------------------------------------------- email verification

export async function verifyEmail(input: { token: string }): Promise<{ verified: true; next: "LOGIN" }> {
    await withTransaction(async tx => {
        const found = await findToken(tx, input.token, "VERIFY_EMAIL")
        if (!found) throw new AppError("TOKEN_INVALID")
        const user = await lockOne(tx, found.userId)
        const token = await lockToken(tx, found.id)
        const now = await dbNow(tx)
        if (!token || !tokenUsable(token, now, user.authVersion) || user.lifecycle !== "PENDING_EMAIL") throw new AppError("TOKEN_INVALID")
        await tx.accountToken.update({ where: { id: token.id }, data: { consumedAt: now } })
        await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: now, lifecycle: "PENDING_MFA" } })
        await consumeUserChallenges(tx, user.id)
        await recordActivity(tx, "ACCOUNT_VERIFIED", { actorId: user.id })
    })
    return { verified: true, next: "LOGIN" }
}

export async function resendVerification(input: { email: string }): Promise<{ accepted: true }> {
    const user = await db().user.findUnique({ where: { email: input.email }, select: { id: true, lifecycle: true } })
    if (user && user.lifecycle === "PENDING_EMAIL") {
        await withTransaction(tx => enqueueJob(tx, { kind: "SEND_EMAIL", userId: user.id, purpose: "VERIFY_EMAIL" }, { dedupeKey: jobKeys.email("VERIFY_EMAIL", user.id) }))
    }
    return { accepted: true }
}

// ----------------------------------------------------------- password reset

export async function forgotPassword(input: { email: string }): Promise<{ accepted: true }> {
    const user = await db().user.findUnique({ where: { email: input.email }, select: { id: true, lifecycle: true } })
    if (user && user.lifecycle !== "PENDING_EMAIL") {
        await withTransaction(tx => enqueueJob(tx, { kind: "SEND_EMAIL", userId: user.id, purpose: "RESET_PASSWORD" }, { dedupeKey: jobKeys.email("RESET_PASSWORD", user.id) }))
    }
    return { accepted: true }
}

export async function resetPassword(input: { token: string; newPassword: string }, io: AuthIO): Promise<{ reset: true; next: "LOGIN" }> {
    const preview = await db().accountToken.findUnique({
        where: { tokenDigest: sha256(input.token) },
        select: { purpose: true, user: { select: { username: true, displayName: true, email: true } } }
    })
    if (!preview || preview.purpose !== "RESET_PASSWORD") throw new AppError("TOKEN_INVALID")
    assertAcceptablePassword(input.newPassword, preview.user, "newPassword")
    const passwordHash = await hashPassword(input.newPassword)
    await withTransaction(async tx => {
        const found = await findToken(tx, input.token, "RESET_PASSWORD")
        if (!found) throw new AppError("TOKEN_INVALID")
        const user = await lockOne(tx, found.userId)
        const token = await lockToken(tx, found.id)
        const now = await dbNow(tx)
        if (!token || !tokenUsable(token, now, user.authVersion)) throw new AppError("TOKEN_INVALID")
        await tx.accountToken.update({ where: { id: token.id }, data: { consumedAt: now } })
        await tx.user.update({ where: { id: user.id }, data: { passwordHash, authVersion: { increment: 1 } } })
        await revokeUserSessions(tx, user.id)
        await consumeUserChallenges(tx, user.id)
        await invalidateTokens(tx, user.id, ["RECOVER_FACTOR", "RESET_PASSWORD"])
        await appendJournal(tx, journalScope.credentials(user.identityKey), "CREDENTIALS_CHANGED", { reason: "PASSWORD_RESET", by: "member" })
    })
    clearSessionCookie(io.res)
    clearChallengeCookie(io.res)
    return { reset: true, next: "LOGIN" }
}

// ----------------------------------------------------------- reauthenticate

export async function reauthenticate(member: MemberPrincipal, input: { currentPassword: string }, io: AuthIO): Promise<AuthView> {
    const stored = await db().user.findUniqueOrThrow({ where: { id: member.user.id }, select: { passwordHash: true } })
    if (!(await verifyPassword(stored.passwordHash, input.currentPassword))) throw new AppError("INVALID_CREDENTIALS")
    const challenge = await withTransaction(async tx => {
        const user = await lockOne(tx, member.user.id)
        const session = await tx.session.findUnique({ where: { id: member.sessionId }, select: { revokedAt: true, authVersion: true } })
        if (!session || session.revokedAt || session.authVersion !== user.authVersion) throw new AppError("SESSION_EXPIRED")
        return createChallenge(tx, user, "REAUTH", { linkedSessionId: member.sessionId })
    })
    setChallengeCookie(io.res, challenge.token, challenge.expiresAt)
    return memberView(db(), {
        userId: member.user.id,
        csrfToken: member.csrfToken,
        expiresAt: member.expiresAt,
        authenticatedAt: member.authenticatedAt,
        pendingReauth: { csrfToken: csrfTokenFor("challenge", challenge.token), expiresAt: challenge.expiresAt }
    })
}

// --------------------------------------------------------------- enrollment

type EnrollPrincipal = MemberPrincipal | ChallengePrincipal

export async function beginMfaEnrollment(principal: EnrollPrincipal): Promise<{ enrollmentId: string; provisioningUri: string; expiresAt: string }> {
    const result = await withTransaction(async tx => {
        const user = await lockOne(tx, principal.user.id)
        const now = await dbNow(tx)
        await tx.mfaEnrollment.updateMany({ where: { userId: user.id, state: "PENDING" }, data: { state: "REVOKED", revokedAt: now } })
        const { secret, sealed } = newEnrollmentSecret(user.identityKey)
        const expiresAt = new Date(now.getTime() + ENROLLMENT_TTL_MS)
        await tx.mfaEnrollment.create({ data: { ...sealed, userId: user.id, state: "PENDING", pendingExpiresAt: expiresAt, createdAt: now } })
        const account = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { username: true } })
        return { enrollmentId: sealed.id, provisioningUri: provisioningUri(secret, account.username), expiresAt: expiresAt.toISOString() }
    })
    return result
}

export async function confirmMfaEnrollment(principal: EnrollPrincipal, input: { enrollmentId: string; code: string }, io: AuthIO): Promise<{ auth: AuthView; recoveryCodes: string[] }> {
    const result = await withTransaction(async tx => {
        const user = await lockOne(tx, principal.user.id)
        const now = await dbNow(tx)
        const rows = await tx.$queryRaw<Array<{ id: string; encryptedSecret: Uint8Array; nonce: Uint8Array; authenticationTag: Uint8Array; keyVersion: string; pendingExpiresAt: Date | null }>>`
            SELECT id::text AS id, "encryptedSecret", nonce, "authenticationTag", "keyVersion", "pendingExpiresAt"
            FROM "MfaEnrollment" WHERE id = ${input.enrollmentId}::uuid AND "userId" = ${user.id} AND state = 'PENDING' FOR UPDATE`
        const pending = rows[0]
        if (!pending || !pending.pendingExpiresAt || pending.pendingExpiresAt <= now) throw new AppError("TOKEN_INVALID")
        const secret = openEnrollmentSecret(pending, user.identityKey)
        const step = await verifyTotp(secret, input.code, null, Math.floor(now.getTime() / 1000))
        if (step === null) return { ok: false as const }
        const previous = await tx.mfaEnrollment.findFirst({ where: { userId: user.id, state: "ACTIVE" }, select: { id: true } })
        if (previous) await tx.mfaEnrollment.update({ where: { id: previous.id }, data: { state: "REVOKED", revokedAt: now } })
        await tx.mfaEnrollment.update({
            where: { id: pending.id },
            data: { state: "ACTIVE", confirmedAt: now, pendingExpiresAt: null, lastAcceptedStep: BigInt(step) }
        })
        const { codes, digests } = newRecoveryCodes()
        await tx.recoveryCode.createMany({ data: digests.map(codeDigest => ({ enrollmentId: pending.id, codeDigest })) })
        // A new factor retires earlier sessions and challenges.
        const authVersion = user.authVersion + 1
        const lifecycle = (user.lifecycle === "PENDING_MFA" ? "ACTIVE" : user.lifecycle) as AccountLifecycle
        await tx.user.update({ where: { id: user.id }, data: { authVersion, lifecycle } })
        await revokeUserSessions(tx, user.id)
        await consumeUserChallenges(tx, user.id)
        if (previous) {
            await appendJournal(tx, journalScope.credentials(user.identityKey), "CREDENTIALS_CHANGED", { reason: "MFA_REENROLLED", by: "member" })
        }
        const updated: LockedMember = { ...user, authVersion, lifecycle }
        const outcome = await completeFactor(tx, updated, io, principal.kind === "member" ? { authenticatedAt: principal.authenticatedAt } : {})
        return { ok: true as const, outcome, codes }
    })
    if (!result.ok) throw new AppError("INVALID_CREDENTIALS")
    return { auth: await respond(io, result.outcome), recoveryCodes: result.codes }
}

// ------------------------------------------------------- second factor

const MAX_CHALLENGE_FAILURES = 5

async function lockChallenge(tx: Tx, challenge: ChallengePrincipal) {
    const rows = await tx.$queryRaw<Array<{ consumedAt: Date | null; expiresAt: Date; failedAttempts: number; authVersion: number; factorVerifiedAt: Date | null }>>`
        SELECT "consumedAt", "expiresAt", "failedAttempts", "authVersion", "factorVerifiedAt" FROM "AuthChallenge" WHERE id = ${challenge.challengeId}::uuid FOR UPDATE`
    return rows[0] ?? null
}

// Counts a wrong code: conditional update below the cap; the fifth consumes the challenge.
async function recordWrongCode(tx: Tx, challengeId: string): Promise<void> {
    await tx.$executeRaw`
        UPDATE "AuthChallenge"
        SET "failedAttempts" = "failedAttempts" + 1,
            "consumedAt" = CASE WHEN "failedAttempts" + 1 >= ${MAX_CHALLENGE_FAILURES} THEN now() ELSE "consumedAt" END
        WHERE id = ${challengeId}::uuid AND "failedAttempts" < ${MAX_CHALLENGE_FAILURES} AND "consumedAt" IS NULL`
}

type FactorCheck = (tx: Tx, user: LockedMember, enrollment: { id: string; encryptedSecret: Uint8Array; nonce: Uint8Array; authenticationTag: Uint8Array; keyVersion: string; lastAcceptedStep: bigint | null }, now: Date) => Promise<boolean>

async function completeSecondFactor(challenge: ChallengePrincipal, io: AuthIO, check: FactorCheck): Promise<AuthView> {
    const result = await withTransaction(async tx => {
        const user = await lockOne(tx, challenge.user.id)
        const row = await lockChallenge(tx, challenge)
        const now = await dbNow(tx)
        if (!row || row.consumedAt || row.expiresAt <= now || row.authVersion !== user.authVersion || row.factorVerifiedAt) {
            throw new AppError("SESSION_EXPIRED")
        }
        const enrollments = await tx.$queryRaw<Array<{ id: string; encryptedSecret: Uint8Array; nonce: Uint8Array; authenticationTag: Uint8Array; keyVersion: string; lastAcceptedStep: bigint | null }>>`
            SELECT id::text AS id, "encryptedSecret", nonce, "authenticationTag", "keyVersion", "lastAcceptedStep"
            FROM "MfaEnrollment" WHERE "userId" = ${user.id} AND state = 'ACTIVE' FOR UPDATE`
        const enrollment = enrollments[0]
        if (!enrollment) throw new AppError("AUTH_REQUIRED")
        if (!(await check(tx, user, enrollment, now))) {
            await recordWrongCode(tx, challenge.challengeId)
            return { ok: false as const }
        }
        await tx.authChallenge.update({ where: { id: challenge.challengeId }, data: { consumedAt: now } })
        if (challenge.purpose === "REAUTH") {
            const linked = challenge.linkedSessionId
                ? await tx.session.findUnique({ where: { id: challenge.linkedSessionId }, select: { id: true, revokedAt: true, authVersion: true, idleExpiresAt: true, absoluteExpiresAt: true } })
                : null
            if (!linked || linked.revokedAt || linked.authVersion !== user.authVersion || linked.idleExpiresAt <= now || linked.absoluteExpiresAt <= now) {
                throw new AppError("SESSION_EXPIRED")
            }
            await tx.session.update({ where: { id: linked.id }, data: { revokedAt: now } })
            await invalidateTokens(tx, user.id, ["RECOVER_FACTOR"])
            const session = await createSession(tx, user, { deviceLabel: deviceLabelFrom(io.userAgent) })
            return {
                ok: true as const,
                outcome: { kind: "session", token: session.token, userId: user.id, expiresAt: session.expiresAt, absoluteExpiresAt: session.absoluteExpiresAt, authenticatedAt: session.authenticatedAt } as Outcome
            }
        }
        return { ok: true as const, outcome: await completeFactor(tx, user, io) }
    })
    if (!result.ok) throw new AppError("INVALID_CREDENTIALS")
    return respond(io, result.outcome)
}

export function verifyFactor(challenge: ChallengePrincipal, input: { code: string }, io: AuthIO): Promise<AuthView> {
    return completeSecondFactor(challenge, io, async (tx, user, enrollment, now) => {
        const secret = openEnrollmentSecret(enrollment, user.identityKey)
        const step = await verifyTotp(secret, input.code, enrollment.lastAcceptedStep, Math.floor(now.getTime() / 1000))
        if (step === null) return false
        // Replay prevention: the step must advance, atomically with the lock held.
        const updated = await tx.$executeRaw`
            UPDATE "MfaEnrollment" SET "lastAcceptedStep" = ${BigInt(step)}
            WHERE id = ${enrollment.id}::uuid AND ("lastAcceptedStep" IS NULL OR "lastAcceptedStep" < ${BigInt(step)})`
        return updated === 1
    })
}

export function redeemRecoveryCode(challenge: ChallengePrincipal, input: { recoveryCode: string }, io: AuthIO): Promise<AuthView> {
    return completeSecondFactor(challenge, io, async (tx, _user, enrollment, now) => {
        const consumed = await tx.recoveryCode.updateMany({
            where: { enrollmentId: enrollment.id, codeDigest: recoveryCodeDigest(input.recoveryCode), consumedAt: null },
            data: { consumedAt: now }
        })
        return consumed.count === 1
    })
}

// ----------------------------------------------------- lost-factor recovery

export async function startFactorRecovery(challenge: ChallengePrincipal): Promise<{ accepted: true; notBefore: string }> {
    const notBefore = await withTransaction(async tx => {
        const user = await lockOne(tx, challenge.user.id)
        const now = await dbNow(tx)
        const outstanding = await tx.accountToken.findFirst({
            where: { userId: user.id, purpose: "RECOVER_FACTOR", consumedAt: null, invalidatedAt: null, expiresAt: { gt: now } },
            select: { notBefore: true }
        })
        if (outstanding?.notBefore) return outstanding.notBefore
        const token = await issueToken(tx, user, "RECOVER_FACTOR")
        // The worker gives the token a fresh secret when it sends the link.
        await enqueueJob(tx, { kind: "SEND_EMAIL", userId: user.id, purpose: "RECOVER_FACTOR" }, { dedupeKey: jobKeys.email("RECOVER_FACTOR", user.id) })
        return token.notBefore!
    })
    return { accepted: true, notBefore: notBefore.toISOString() }
}

export async function completeFactorRecovery(input: { token: string; password: string }, io: AuthIO): Promise<{ recovered: true; next: "LOGIN" }> {
    const preview = await db().accountToken.findUnique({
        where: { tokenDigest: sha256(input.token) },
        select: { purpose: true, user: { select: { id: true, email: true, passwordHash: true } } }
    })
    if (!preview || preview.purpose !== "RECOVER_FACTOR") throw new AppError("TOKEN_INVALID")
    // auth.password.account is enforced here: the account is only known from the token.
    const subject = normalizeEmail(preview.user.email)
    await assertNotBlocked("auth.password.account", subject)
    if (!(await verifyPassword(preview.user.passwordHash, input.password))) {
        await recordFailure("auth.password.account", subject)
        throw new AppError("INVALID_CREDENTIALS")
    }
    await withTransaction(async tx => {
        const found = await findToken(tx, input.token, "RECOVER_FACTOR")
        if (!found) throw new AppError("TOKEN_INVALID")
        const user = await lockOne(tx, found.userId)
        const token = await lockToken(tx, found.id)
        const now = await dbNow(tx)
        if (!token || !tokenUsable(token, now, user.authVersion)) throw new AppError("TOKEN_INVALID")
        if (token.notBefore && token.notBefore > now) {
            throw new AppError("CONFLICT", { message: `Factor recovery becomes available at ${token.notBefore.toISOString()}.` })
        }
        await tx.accountToken.update({ where: { id: token.id }, data: { consumedAt: now } })
        await tx.mfaEnrollment.updateMany({ where: { userId: user.id, state: { in: ["ACTIVE", "PENDING"] } }, data: { state: "REVOKED", revokedAt: now } })
        await tx.user.update({ where: { id: user.id }, data: { authVersion: { increment: 1 } } })
        await revokeUserSessions(tx, user.id)
        await consumeUserChallenges(tx, user.id)
        await appendJournal(tx, journalScope.credentials(user.identityKey), "CREDENTIALS_CHANGED", { reason: "FACTOR_RECOVERED", by: "member" })
        await enqueueJob(tx, { kind: "SEND_EMAIL", userId: user.id, purpose: "FACTOR_RECOVERED" }, { dedupeKey: jobKeys.email("FACTOR_RECOVERED", user.id) })
    })
    clearSessionCookie(io.res)
    clearChallengeCookie(io.res)
    return { recovered: true, next: "LOGIN" }
}

// ---------------------------------------------------------- change password

export async function changePassword(member: MemberPrincipal, input: { currentPassword: string; newPassword: string }, io: AuthIO): Promise<AuthView> {
    const stored = await db().user.findUniqueOrThrow({ where: { id: member.user.id }, select: { passwordHash: true, username: true, displayName: true, email: true } })
    if (!(await verifyPassword(stored.passwordHash, input.currentPassword))) throw new AppError("INVALID_CREDENTIALS")
    assertAcceptablePassword(input.newPassword, stored, "newPassword")
    const passwordHash = await hashPassword(input.newPassword)
    const outcome = await withTransaction(async tx => {
        const user = await lockOne(tx, member.user.id)
        const session = await tx.session.findUnique({ where: { id: member.sessionId }, select: { revokedAt: true, authVersion: true } })
        if (!session || session.revokedAt || session.authVersion !== user.authVersion) throw new AppError("SESSION_EXPIRED")
        await tx.user.update({ where: { id: user.id }, data: { passwordHash, authVersion: { increment: 1 } } })
        await revokeUserSessions(tx, user.id)
        await consumeUserChallenges(tx, user.id)
        await invalidateTokens(tx, user.id, ["RECOVER_FACTOR", "RESET_PASSWORD"])
        await appendJournal(tx, journalScope.credentials(user.identityKey), "CREDENTIALS_CHANGED", { reason: "PASSWORD_CHANGED", by: "member" })
        const created = await createSession(tx, { ...user, authVersion: user.authVersion + 1 }, {
            authenticatedAt: member.authenticatedAt, deviceLabel: deviceLabelFrom(io.userAgent)
        })
        return { kind: "session", token: created.token, userId: user.id, expiresAt: created.expiresAt, absoluteExpiresAt: created.absoluteExpiresAt, authenticatedAt: created.authenticatedAt } as Outcome
    })
    return respond(io, outcome)
}

// ---------------------------------------------------------------- sessions

export interface SessionDto {
    id: string
    deviceLabel: string | null
    createdAt: string
    lastSeenAt: string
    expiresAt: string
    isCurrent: boolean
}

export async function listSessions(member: MemberPrincipal): Promise<{ items: SessionDto[] }> {
    const rows = await db().$queryRaw<Array<{ id: string; deviceLabel: string | null; createdAt: Date; lastSeenAt: Date; expiresAt: Date }>>`
        SELECT id::text AS id, "deviceLabel", "createdAt", "lastSeenAt", LEAST("idleExpiresAt", "absoluteExpiresAt") AS "expiresAt"
        FROM "Session"
        WHERE "userId" = ${member.user.id} AND "revokedAt" IS NULL AND "idleExpiresAt" > now() AND "absoluteExpiresAt" > now()
          AND "authVersion" = ${member.user.authVersion}
        ORDER BY "createdAt" DESC, id DESC LIMIT 50`
    return {
        items: rows.map(row => ({
            id: row.id,
            deviceLabel: row.deviceLabel,
            createdAt: row.createdAt.toISOString(),
            lastSeenAt: row.lastSeenAt.toISOString(),
            expiresAt: row.expiresAt.toISOString(),
            isCurrent: row.id === member.sessionId
        }))
    }
}

export async function revokeSession(member: MemberPrincipal, sessionId: string, io: AuthIO): Promise<{ revoked: true }> {
    const revoked = await db().$executeRaw`
        UPDATE "Session" SET "revokedAt" = now() WHERE id = ${sessionId}::uuid AND "userId" = ${member.user.id} AND "revokedAt" IS NULL`
    if (revoked === 0) throw new AppError("NOT_FOUND")
    if (sessionId === member.sessionId) {
        clearSessionCookie(io.res)
        clearChallengeCookie(io.res)
    }
    return { revoked: true }
}

export async function logout(principal: MemberPrincipal | ChallengePrincipal | { kind: "anonymous" }, io: AuthIO): Promise<{ loggedOut: true }> {
    if (principal.kind === "member") {
        await withTransaction(async tx => {
            const now = await dbNow(tx)
            await tx.session.updateMany({ where: { id: principal.sessionId, revokedAt: null }, data: { revokedAt: now } })
            await tx.authChallenge.updateMany({ where: { linkedSessionId: principal.sessionId, consumedAt: null }, data: { consumedAt: now } })
        })
    } else if (principal.kind === "challenge") {
        await db().$executeRaw`UPDATE "AuthChallenge" SET "consumedAt" = now() WHERE id = ${principal.challengeId}::uuid AND "consumedAt" IS NULL`
    }
    clearSessionCookie(io.res)
    clearChallengeCookie(io.res)
    return { loggedOut: true }
}

export async function logoutAll(member: MemberPrincipal, io: AuthIO): Promise<{ loggedOut: true }> {
    await withTransaction(async tx => {
        await lockOne(tx, member.user.id)
        await revokeUserSessions(tx, member.user.id)
        await consumeUserChallenges(tx, member.user.id)
    })
    clearSessionCookie(io.res)
    clearChallengeCookie(io.res)
    return { loggedOut: true }
}
