import { getConfig } from "../config"
import type { MemberPrincipal } from "../auth/principal"
import { consumeUserChallenges, revokeUserSessions } from "../auth/sessions"
import { hmac, randomToken, sha256 } from "../crypto"
import { decodeCursor, pageOf } from "../cursor"
import { db, Prisma } from "../db/prisma"
import { ADVISORY, advisoryXactLock, dbNow, lockMembers, type Tx, withTransaction } from "../db/transaction"
import { AppError } from "../errors"
import { featureState, invalidateFeatureCache, RELEASE_FEATURES } from "../features"
import { ALL_FEATURE_KEYS, type FeatureKey } from "../config"
import { type IdempotencyContext, recordReceipt, runIdempotent } from "../idempotency"
import { nextStamp } from "../members/service"
import { appendJournal, journalScope } from "../privacyJournal"
import { normalizeEmail } from "../text"
import { writeAudit } from "./audit"
import { queueModerationNotice } from "./notices"

// Staff and administrator operations (MINGROVE sections 4 and 6.4; D-15, D-22, D-36).

// ------------------------------------------------------------ accounts

export interface StaffAccountStatusDto {
    id: number
    username: string
    displayName: string
    role: "MEMBER" | "MODERATOR" | "ADMIN"
    lifecycle: "PENDING_EMAIL" | "PENDING_MFA" | "ACTIVE" | "DEACTIVATED" | "DELETION_PENDING"
    moderation: "CLEAR" | "SUSPENDED"
    createdAt: string
    updatedAt: string
}

const STATUS_SELECT = { id: true, username: true, displayName: true, role: true, lifecycle: true, moderation: true, createdAt: true, updatedAt: true } as const

function toStatus(row: { id: number; username: string; displayName: string; role: string; lifecycle: string; moderation: string; createdAt: Date; updatedAt: Date }): StaffAccountStatusDto {
    return {
        id: row.id, username: row.username, displayName: row.displayName, role: row.role as "MEMBER", lifecycle: row.lifecycle as "ACTIVE",
        moderation: row.moderation as "CLEAR", createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString()
    }
}

// D-15: handle or display-name prefix, at least two characters; every search
// writes an ACCOUNT_LOOKUP audit row with the result count, not the query.
export async function searchAccounts(staff: MemberPrincipal, query: { q: string; cursor?: string; limit: number }) {
    const prefix = query.q.trim().toLowerCase()
    if (prefix.length < 2) throw new AppError("VALIDATION_ERROR", { fields: { q: "Enter at least two characters." } })
    const scope = { kind: "admin-users", filter: `q=${prefix}`, viewer: staff.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const pattern = prefix.replace(/[\\%_]/g, character => `\\${character}`) + "%"
    const after = position ? Prisma.sql`AND (u.username, u.id) > (${String(position[0])}, ${Number(position[1])}::int)` : Prisma.empty
    const rows = await db().$queryRaw<Array<{ id: number; username: string; displayName: string; role: string; lifecycle: string; moderation: string; createdAt: Date; updatedAt: Date }>>`
        SELECT u.id, u.username, u."displayName", u.role::text AS role, u.lifecycle::text AS lifecycle, u.moderation::text AS moderation, u."createdAt", u."updatedAt"
        FROM "User" u WHERE (lower(u.username) LIKE ${pattern} OR lower(u."displayName") LIKE ${pattern}) ${after}
        ORDER BY u.username ASC, u.id ASC LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.username, row.id])
    await withTransaction(tx => writeAudit(tx, { actor: staff.user, action: "ACCOUNT_LOOKUP", targetKind: "account", targetRef: "search", details: { resultCount: page.items.length } }))
    return { items: page.items.map(toStatus), nextCursor: page.nextCursor }
}

export async function getAccountStatus(userId: number): Promise<StaffAccountStatusDto> {
    const user = await db().user.findUnique({ where: { id: userId }, select: STATUS_SELECT })
    if (!user) throw new AppError("NOT_FOUND")
    return toStatus(user)
}

async function remainingAdministrators(tx: Tx, excludingId: number): Promise<number> {
    await advisoryXactLock(tx, ADVISORY.lastAdministrator)
    return tx.user.count({ where: { role: "ADMIN", lifecycle: "ACTIVE", moderation: "CLEAR", id: { not: excludingId } } })
}

export interface StatusChange {
    moderation?: "CLEAR" | "SUSPENDED"
    role?: "MEMBER" | "MODERATOR" | "ADMIN"
    reason: string
    expectedUpdatedAt: Date
}

export async function changeAccountStatus(staff: MemberPrincipal, userId: number, change: StatusChange): Promise<StaffAccountStatusDto> {
    const actorIsAdmin = staff.user.role === "ADMIN"
    if (userId === staff.user.id) throw new AppError("FORBIDDEN")
    if (change.role !== undefined && !actorIsAdmin) throw new AppError("FORBIDDEN")
    await withTransaction(async tx => {
        const target = (await lockMembers(tx, [userId])).get(userId)
        if (!target) throw new AppError("NOT_FOUND")
        // Moderators act on regular members only.
        if (!actorIsAdmin && target.role !== "MEMBER") throw new AppError("FORBIDDEN")
        const current = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { updatedAt: true, suspendedAt: true } })
        if (current.updatedAt.getTime() !== change.expectedUpdatedAt.getTime()) throw new AppError("STALE_VERSION")
        const role = change.role ?? (target.role as "MEMBER")
        const moderation = change.moderation ?? (target.moderation as "CLEAR")
        const losesAdmin = target.role === "ADMIN" && (role !== "ADMIN" || moderation === "SUSPENDED")
        if (losesAdmin && (await remainingAdministrators(tx, userId)) === 0) {
            throw new AppError("CONFLICT", { message: "The last active administrator cannot be removed." })
        }
        const now = await dbNow(tx)
        const revoke = moderation === "SUSPENDED" || role !== target.role
        await tx.user.update({
            where: { id: userId },
            data: {
                role, moderation,
                suspendedAt: moderation === "SUSPENDED" ? current.suspendedAt ?? now : null,
                ...(revoke ? { authVersion: { increment: 1 } } : {}),
                updatedAt: nextStamp(current.updatedAt, now)
            }
        })
        if (revoke) {
            await revokeUserSessions(tx, userId)
            await consumeUserChallenges(tx, userId)
        }
        const action = change.role !== undefined ? "ROLE_CHANGE" : moderation === "SUSPENDED" ? "SUSPEND" : "UNSUSPEND"
        const actionId = await writeAudit(tx, {
            actor: staff.user, action, targetKind: "account", targetRef: `user:${target.identityKey}`, reason: change.reason,
            details: change.role !== undefined ? { from: target.role, to: role } : { moderation }
        })
        await appendJournal(tx, journalScope.account(target.identityKey), "ACCOUNT_STATE", {
            lifecycle: target.lifecycle as "ACTIVE", moderation, role, by: "staff", actionId
        })
        // Suspension and reinstatement are told to the member with the reason
        // (D-36). Role changes are staff arrangements and send no notice.
        if (change.role === undefined && moderation !== target.moderation) await queueModerationNotice(tx, userId, actionId)
    })
    return getAccountStatus(userId)
}

// ------------------------------------------------------- content moderation

export interface ModerationInput {
    targetKind: "POST" | "COMMENT"
    targetId: number
    action: "HIDE" | "RESTORE"
    reason: string
    reportId?: string
}

export async function moderateContent(staff: MemberPrincipal, input: ModerationInput, idempotency: IdempotencyContext) {
    const actorIsAdmin = staff.user.role === "ADMIN"
    return runIdempotent(idempotency, {
        create: async context => {
            const result = await withTransaction(async tx => {
                const table = input.targetKind === "POST" ? Prisma.raw(`"Post"`) : Prisma.raw(`"Comment"`)
                const rows = await tx.$queryRaw<Array<{ resourceKey: string; authorId: number; authorRole: string; moderation: string }>>`
                    SELECT t."resourceKey"::text AS "resourceKey", t."authorId" AS "authorId", u.role::text AS "authorRole", t.moderation::text AS moderation
                    FROM ${table} t JOIN "User" u ON u.id = t."authorId" WHERE t.id = ${input.targetId} FOR UPDATE OF t`
                const target = rows[0]
                if (!target) throw new AppError("NOT_FOUND")
                if (!actorIsAdmin && target.authorRole !== "MEMBER") throw new AppError("FORBIDDEN")
                if (input.reportId && !(await tx.report.findUnique({ where: { id: input.reportId }, select: { id: true } }))) throw new AppError("NOT_FOUND")
                const moderation = input.action === "HIDE" ? "HIDDEN" : "VISIBLE"
                await tx.$executeRaw`UPDATE ${table} SET moderation = ${moderation}::"ContentModeration", "updatedAt" = now() WHERE id = ${input.targetId}`
                const kind = input.targetKind === "POST" ? "post" : "comment"
                const actionId = await writeAudit(tx, {
                    actor: staff.user, action: input.action === "HIDE" ? "CONTENT_HIDE" : "CONTENT_RESTORE", targetKind: kind,
                    targetRef: `${kind}:${target.resourceKey}`, reason: input.reason, reportId: input.reportId ?? null, operationKey: context.key
                })
                const scopeKey = input.targetKind === "POST" ? journalScope.post(target.resourceKey) : journalScope.comment(target.resourceKey)
                await appendJournal(tx, scopeKey, "CONTENT_STATE", { state: moderation, by: "staff", actionId })
                // The author learns what changed and why (D-36); a repeat of the
                // current state changes nothing, so it sends nothing.
                if (target.moderation !== moderation && target.authorId !== staff.user.id) await queueModerationNotice(tx, target.authorId, actionId)
                await recordReceipt(tx, context, `action:${actionId}`, 200)
                return { actionId, moderation: moderation as "VISIBLE" | "HIDDEN" }
            })
            return { status: 200, data: result }
        },
        replay: async receipt => {
            const actionId = String(receipt.resourceRef).split(":")[1]
            const action = await db().moderationAction.findUnique({ where: { id: actionId }, select: { action: true } })
            if (!action) throw new AppError("NOT_FOUND")
            return { status: receipt.httpStatus, data: { actionId, moderation: (action.action === "CONTENT_HIDE" ? "HIDDEN" : "VISIBLE") as "VISIBLE" | "HIDDEN" } }
        }
    })
}

// ----------------------------------------------------------------- invites

const INVITE_TTL_MS = 72 * 60 * 60 * 1000

export function inviteEmailDigest(email: string) {
    return hmac(getConfig().INVITE_HMAC_KEY, `invite-email:${normalizeEmail(email)}`)
}

export interface InviteDto {
    id: string
    state: "AVAILABLE" | "USED" | "EXPIRED" | "REVOKED"
    emailBound: boolean
    createdAt: string
    expiresAt: string
}

function inviteState(row: { consumedAt: Date | null; revokedAt: Date | null; expiresAt: Date }): InviteDto["state"] {
    if (row.revokedAt) return "REVOKED"
    if (row.consumedAt) return "USED"
    if (row.expiresAt.getTime() <= Date.now()) return "EXPIRED"
    return "AVAILABLE"
}

export async function listInvites(admin: MemberPrincipal, query: { state?: InviteDto["state"]; cursor?: string; limit: number }) {
    const scope = { kind: "invites", filter: `state=${query.state ?? ""}`, viewer: admin.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`]
    if (query.state === "REVOKED") conditions.push(Prisma.sql`"revokedAt" IS NOT NULL`)
    if (query.state === "USED") conditions.push(Prisma.sql`"consumedAt" IS NOT NULL`)
    if (query.state === "EXPIRED") conditions.push(Prisma.sql`"revokedAt" IS NULL AND "consumedAt" IS NULL AND "expiresAt" <= now()`)
    if (query.state === "AVAILABLE") conditions.push(Prisma.sql`"revokedAt" IS NULL AND "consumedAt" IS NULL AND "expiresAt" > now()`)
    if (position) conditions.push(Prisma.sql`("createdAt", id) < (${new Date(String(position[0]))}::timestamptz, ${String(position[1])}::uuid)`)
    const rows = await db().$queryRaw<Array<{ id: string; intendedEmailDigest: Uint8Array | null; consumedAt: Date | null; revokedAt: Date | null; expiresAt: Date; createdAt: Date }>>`
        SELECT id::text AS id, "intendedEmailDigest", "consumedAt", "revokedAt", "expiresAt", "createdAt" FROM "DemoInvite"
        WHERE ${Prisma.join(conditions, " AND ")} ORDER BY "createdAt" DESC, id DESC LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.createdAt.toISOString(), row.id])
    return {
        items: page.items.map(row => ({ id: row.id, state: inviteState(row), emailBound: row.intendedEmailDigest !== null, createdAt: row.createdAt.toISOString(), expiresAt: row.expiresAt.toISOString() })),
        nextCursor: page.nextCursor
    }
}

export interface InviteIssued {
    inviteId: string
    inviteUrl: string | null
    expiresAt: string
}

export async function issueInvite(admin: MemberPrincipal, input: { intendedEmail?: string }, idempotency: IdempotencyContext) {
    const config = getConfig()
    return runIdempotent<InviteIssued>(idempotency, {
        create: async context => {
            const token = randomToken()
            const invite = await withTransaction(async tx => {
                await advisoryXactLock(tx, ADVISORY.quotaWindow)
                const recent = await tx.$queryRaw<{ count: number }[]>`SELECT count(*)::int AS count FROM "DemoInvite" WHERE "createdAt" > now() - interval '7 days'`
                if (recent[0].count >= config.WEEKLY_INVITES) throw new AppError("QUOTA_EXCEEDED")
                const now = await dbNow(tx)
                const created = await tx.demoInvite.create({
                    data: {
                        tokenDigest: sha256(token), intendedEmailDigest: input.intendedEmail ? inviteEmailDigest(input.intendedEmail) : null,
                        issuedById: admin.user.id, expiresAt: new Date(now.getTime() + INVITE_TTL_MS), createdAt: now
                    },
                    select: { id: true, expiresAt: true }
                })
                await writeAudit(tx, { actor: admin.user, action: "INVITE_ISSUED", targetKind: "invite", targetRef: `invite:${created.id}`, details: { emailBound: Boolean(input.intendedEmail) } })
                await recordReceipt(tx, context, `invite:${created.id}`, 201)
                return created
            })
            const base = config.APP_URL.replace(/\/$/, "")
            return { status: 201, data: { inviteId: invite.id, inviteUrl: `${base}/register#invite=${token}`, expiresAt: invite.expiresAt.toISOString() } }
        },
        // The invitation URL is a one-time secret: a retry cannot show it again.
        replay: async receipt => {
            const id = String(receipt.resourceRef).split(":")[1]
            const invite = await db().demoInvite.findUniqueOrThrow({ where: { id }, select: { expiresAt: true } })
            return { status: receipt.httpStatus, data: { inviteId: id, inviteUrl: null, expiresAt: invite.expiresAt.toISOString() } }
        }
    })
}

export async function revokeInvite(admin: MemberPrincipal, inviteId: string) {
    await withTransaction(async tx => {
        const rows = await tx.$queryRaw<Array<{ consumedAt: Date | null; revokedAt: Date | null }>>`
            SELECT "consumedAt", "revokedAt" FROM "DemoInvite" WHERE id = ${inviteId}::uuid FOR UPDATE`
        const invite = rows[0]
        if (!invite) throw new AppError("NOT_FOUND")
        if (invite.revokedAt) return
        if (invite.consumedAt) throw new AppError("NOT_FOUND")
        await tx.$executeRaw`UPDATE "DemoInvite" SET "revokedAt" = now() WHERE id = ${inviteId}::uuid`
        await writeAudit(tx, { actor: admin.user, action: "INVITE_REVOKED", targetKind: "invite", targetRef: `invite:${inviteId}` })
    })
    return { revoked: true as const }
}

// --------------------------------------------------------- feature controls

export interface FeatureControlDto {
    key: FeatureKey
    configuredEnabled: boolean
    effectiveEnabled: boolean
    version: number
    updatedAt: string
    reason: string | null
}

const REASONS: Record<string, string | null> = {
    ENABLED: null,
    PAUSED_BY_ADMIN: "Paused by an administrator.",
    EMERGENCY_PAUSE: "Paused by the deployment emergency flag.",
    UNAVAILABLE: "Control state unavailable; paused for safety."
}

async function ensureControls() {
    await db().$executeRaw`
        INSERT INTO "FeatureControl" (key, enabled, version, "updatedAt")
        SELECT k, true, 1, now() FROM unnest(${[...ALL_FEATURE_KEYS]}::text[]) AS k
        ON CONFLICT (key) DO NOTHING`
}

async function controlDto(key: FeatureKey): Promise<FeatureControlDto> {
    const row = await db().featureControl.findUniqueOrThrow({ where: { key } })
    const state = await featureState(key)
    return { key, configuredEnabled: row.enabled, effectiveEnabled: state.effectiveEnabled && RELEASE_FEATURES[key] !== undefined, version: row.version, updatedAt: row.updatedAt.toISOString(), reason: REASONS[state.reason] }
}

export async function listFeatureControls() {
    await ensureControls()
    invalidateFeatureCache()
    return { items: await Promise.all(ALL_FEATURE_KEYS.map(controlDto)) }
}

export async function changeFeatureControl(admin: MemberPrincipal, input: { key: FeatureKey; enabled: boolean; expectedVersion: number; reason: string }) {
    await ensureControls()
    await withTransaction(async tx => {
        const rows = await tx.$queryRaw<Array<{ version: number; enabled: boolean }>>`SELECT version, enabled FROM "FeatureControl" WHERE key = ${input.key} FOR UPDATE`
        const control = rows[0]
        if (!control) throw new AppError("NOT_FOUND")
        if (control.version !== input.expectedVersion) throw new AppError("STALE_VERSION")
        await tx.$executeRaw`
            UPDATE "FeatureControl" SET enabled = ${input.enabled}, version = version + 1, "updatedById" = ${admin.user.id}, "updatedAt" = now()
            WHERE key = ${input.key}`
        await writeAudit(tx, { actor: admin.user, action: "FEATURE_CONTROL_CHANGED", targetKind: "feature", targetRef: `feature:${input.key}`, reason: input.reason, details: { enabled: input.enabled } })
    })
    invalidateFeatureCache()
    return controlDto(input.key)
}

// ------------------------------------------------------- session revocation

export async function revokeSessionsAsAdmin(admin: MemberPrincipal, input: { userId?: number; all?: true; reason: string }) {
    return withTransaction(async tx => {
        let revoked: number
        if (input.userId !== undefined) {
            const target = await tx.user.findUnique({ where: { id: input.userId }, select: { id: true, identityKey: true } })
            if (!target) throw new AppError("NOT_FOUND")
            revoked = await revokeUserSessions(tx, target.id, target.id === admin.user.id ? { exceptSessionId: admin.sessionId } : {})
            await consumeUserChallenges(tx, target.id)
            await writeAudit(tx, { actor: admin.user, action: "SESSIONS_REVOKED", targetKind: "account", targetRef: `user:${target.identityKey}`, reason: input.reason, details: { revoked } })
        } else {
            // Everyone else is signed out; the acting administrator keeps this session.
            revoked = await tx.$executeRaw`UPDATE "Session" SET "revokedAt" = now() WHERE "revokedAt" IS NULL AND id <> ${admin.sessionId}::uuid`
            await tx.$executeRaw`UPDATE "AuthChallenge" SET "consumedAt" = now() WHERE "consumedAt" IS NULL`
            await writeAudit(tx, { actor: admin.user, action: "SESSIONS_REVOKED_ALL", targetKind: "account", targetRef: "all", reason: input.reason, details: { revoked } })
        }
        return { revokedCount: revoked }
    })
}
