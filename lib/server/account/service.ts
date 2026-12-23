import type { ServerResponse } from "node:http"
import { pipeline } from "node:stream/promises"
import { clearChallengeCookie, clearSessionCookie, setChallengeCookie, setSessionCookie } from "../auth/cookies"
import { csrfTokenFor } from "../auth/csrf"
import type { ChallengePrincipal, MemberPrincipal } from "../auth/principal"
import { consumeUserChallenges, createChallenge, createSession, deviceLabelFrom, revokeUserSessions } from "../auth/sessions"
import { type AuthView, challengeView, memberView } from "../auth/view"
import { decodeCursor, pageOf } from "../cursor"
import { db, Prisma } from "../db/prisma"
import { dbNow, lockMembers, type LockedMember, type Tx, withTransaction } from "../db/transaction"
import { AppError } from "../errors"
import { cancelJob, enqueueJob, jobKeys } from "../jobs"
import { appendJournal, journalScope } from "../privacyJournal"
import { recordActivity } from "../social/events"
import { mediaStore } from "../storage/store"

// AccountService (MINGROVE section 6.6): deactivation, reactivation, deletion
// with a 14-day grace period, and data exports.

export const DELETION_GRACE_MS = 14 * 24 * 60 * 60 * 1000
type Principal = MemberPrincipal | ChallengePrincipal

async function lockOwner(tx: Tx, userId: number): Promise<LockedMember> {
    const member = (await lockMembers(tx, [userId])).get(userId)
    if (!member) throw new AppError("SESSION_EXPIRED")
    return member
}

function accountState(user: Pick<LockedMember, "moderation" | "role">, lifecycle: string, extra: { graceEndsAt?: Date; by?: "member" | "staff" | "system" } = {}) {
    return {
        lifecycle: lifecycle as "ACTIVE",
        moderation: user.moderation as "CLEAR",
        role: user.role as "MEMBER",
        ...(extra.graceEndsAt ? { graceEndsAt: extra.graceEndsAt.toISOString() } : {}),
        by: extra.by ?? "member"
    }
}

function clearCookies(res: ServerResponse) {
    clearSessionCookie(res)
    clearChallengeCookie(res)
}

// ------------------------------------------------------------ deactivation

export async function deactivateAccount(member: MemberPrincipal, res: ServerResponse): Promise<{ lifecycle: "DEACTIVATED" }> {
    await withTransaction(async tx => {
        const user = await lockOwner(tx, member.user.id)
        if (user.lifecycle !== "ACTIVE") throw new AppError("CONFLICT")
        const now = await dbNow(tx)
        await tx.user.update({ where: { id: user.id }, data: { lifecycle: "DEACTIVATED", deactivatedAt: now, authVersion: { increment: 1 } } })
        await revokeUserSessions(tx, user.id)
        await consumeUserChallenges(tx, user.id)
        await appendJournal(tx, journalScope.account(user.identityKey), "ACCOUNT_STATE", accountState(user, "DEACTIVATED"))
        await recordActivity(tx, "ACCOUNT_DEACTIVATED", { actorId: user.id })
    })
    clearCookies(res)
    return { lifecycle: "DEACTIVATED" }
}

export async function reactivateAccount(challenge: ChallengePrincipal, io: { res: ServerResponse; userAgent?: string }): Promise<AuthView> {
    const session = await withTransaction(async tx => {
        const user = await lockOwner(tx, challenge.user.id)
        if (user.lifecycle !== "DEACTIVATED" || user.moderation !== "CLEAR") throw new AppError("CONFLICT")
        await tx.user.update({ where: { id: user.id }, data: { lifecycle: "ACTIVE", deactivatedAt: null } })
        await consumeUserChallenges(tx, user.id)
        await appendJournal(tx, journalScope.account(user.identityKey), "ACCOUNT_STATE", accountState(user, "ACTIVE"))
        await recordActivity(tx, "ACCOUNT_REACTIVATED", { actorId: user.id })
        return createSession(tx, user, { deviceLabel: deviceLabelFrom(io.userAgent) })
    })
    setSessionCookie(io.res, session.token, session.absoluteExpiresAt)
    clearChallengeCookie(io.res)
    return memberView(db(), { userId: challenge.user.id, csrfToken: csrfTokenFor("session", session.token), expiresAt: session.expiresAt, authenticatedAt: session.authenticatedAt })
}

// ----------------------------------------------------------------- deletion

export interface DeletionDto {
    state: "REQUESTED" | "PURGING" | "CANCELED" | "COMPLETED"
    graceEndsAt: string
}

export async function requestDeletion(principal: Principal, res: ServerResponse): Promise<{ status: number; data: DeletionDto }> {
    const result = await withTransaction(async tx => {
        const user = await lockOwner(tx, principal.user.id)
        const open = await tx.accountDeletion.findFirst({ where: { userId: user.id, state: { in: ["REQUESTED", "PURGING"] } }, select: { state: true, graceEndsAt: true } })
        if (open) return { status: 200, data: { state: open.state, graceEndsAt: open.graceEndsAt.toISOString() } as DeletionDto, revoke: false }
        if (user.lifecycle !== "ACTIVE" && user.lifecycle !== "DEACTIVATED") throw new AppError("CONFLICT")
        const now = await dbNow(tx)
        const graceEndsAt = new Date(now.getTime() + DELETION_GRACE_MS)
        const deletion = await tx.accountDeletion.create({
            data: { userId: user.id, userIdentityKey: user.identityKey, previousLifecycle: user.lifecycle as "ACTIVE", requestedAt: now, graceEndsAt },
            select: { id: true }
        })
        await tx.user.update({ where: { id: user.id }, data: { lifecycle: "DELETION_PENDING", authVersion: { increment: 1 } } })
        await revokeUserSessions(tx, user.id)
        await consumeUserChallenges(tx, user.id)
        await enqueueJob(tx, { kind: "FINALIZE_DELETION", deletionId: deletion.id }, { dedupeKey: jobKeys.deletion(deletion.id), resourceKey: deletion.id, runAfter: graceEndsAt })
        await appendJournal(tx, journalScope.account(user.identityKey), "ACCOUNT_STATE", accountState(user, "DELETION_PENDING", { graceEndsAt }))
        return { status: 202, data: { state: "REQUESTED", graceEndsAt: graceEndsAt.toISOString() } as DeletionDto, revoke: true }
    })
    if (result.revoke) clearCookies(res)
    return { status: result.status, data: result.data }
}

export async function cancelDeletion(challenge: ChallengePrincipal, io: { res: ServerResponse; userAgent?: string }): Promise<{ lifecycle: string }> {
    const outcome = await withTransaction(async tx => {
        const user = await lockOwner(tx, challenge.user.id)
        const rows = await tx.$queryRaw<Array<{ id: string; previousLifecycle: string; graceEndsAt: Date }>>`
            SELECT id::text AS id, "previousLifecycle"::text AS "previousLifecycle", "graceEndsAt" FROM "AccountDeletion"
            WHERE "userId" = ${user.id} AND state = 'REQUESTED' FOR UPDATE`
        const deletion = rows[0]
        const now = await dbNow(tx)
        if (!deletion || user.lifecycle !== "DELETION_PENDING" || deletion.graceEndsAt <= now) throw new AppError("CONFLICT")
        await tx.accountDeletion.update({ where: { id: deletion.id }, data: { state: "CANCELED", canceledAt: now } })
        await cancelJob(tx, jobKeys.deletion(deletion.id))
        const lifecycle = deletion.previousLifecycle as "ACTIVE" | "DEACTIVATED"
        await tx.user.update({ where: { id: user.id }, data: { lifecycle, ...(lifecycle === "DEACTIVATED" ? {} : { deactivatedAt: null }) } })
        await consumeUserChallenges(tx, user.id)
        await appendJournal(tx, journalScope.account(user.identityKey), "ACCOUNT_STATE", accountState(user, lifecycle))
        // A new member session only if the account is now eligible; otherwise
        // a verified restricted context for its remaining own-account actions.
        if (lifecycle === "ACTIVE" && user.moderation === "CLEAR") {
            const session = await createSession(tx, user, { deviceLabel: deviceLabelFrom(io.userAgent) })
            return { lifecycle, session }
        }
        const purpose = user.moderation === "SUSPENDED" ? "PRIVACY_ACCESS" : "REACTIVATE"
        const next = await createChallenge(tx, user, purpose, { factorVerified: true })
        return { lifecycle, challenge: next }
    })
    if (outcome.session) {
        setSessionCookie(io.res, outcome.session.token, outcome.session.absoluteExpiresAt)
        clearChallengeCookie(io.res)
    } else if (outcome.challenge) {
        setChallengeCookie(io.res, outcome.challenge.token, outcome.challenge.expiresAt)
    }
    return { lifecycle: outcome.lifecycle }
}

// ------------------------------------------------------------------ exports

export interface ExportDto {
    id: string
    state: "QUEUED" | "RUNNING" | "READY" | "FAILED" | "CANCELED" | "EXPIRED"
    createdAt: string
    expiresAt: string | null
    byteSize: number | null
    errorCode: "EXPORT_TOO_LARGE" | "INTERNAL_ERROR" | null
}

interface ExportRow {
    id: string
    state: ExportDto["state"]
    createdAt: Date
    expiresAt: Date | null
    byteSize: number | null
    errorCode: string | null
}

function toExportDto(row: ExportRow): ExportDto {
    const expired = row.state === "READY" && row.expiresAt !== null && row.expiresAt.getTime() <= Date.now()
    return {
        id: row.id,
        state: expired ? "EXPIRED" : row.state,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
        byteSize: row.byteSize,
        errorCode: row.state === "FAILED" ? (row.errorCode === "EXPORT_TOO_LARGE" ? "EXPORT_TOO_LARGE" : "INTERNAL_ERROR") : null
    }
}

const EXPORT_COLUMNS = Prisma.sql`id::text AS id, state::text AS state, "createdAt", "expiresAt", "byteSize", "errorCode"`

export async function requestExport(principal: Principal): Promise<{ status: number; data: ExportDto }> {
    return withTransaction(async tx => {
        const user = await lockOwner(tx, principal.user.id)
        const outstanding = await tx.$queryRaw<ExportRow[]>`
            SELECT ${EXPORT_COLUMNS} FROM "AccountExport"
            WHERE "ownerIdentityKey" = ${user.identityKey}::uuid AND state IN ('QUEUED', 'RUNNING', 'READY') FOR UPDATE`
        const current = outstanding[0]
        if (current && !(current.state === "READY" && current.expiresAt && current.expiresAt <= (await dbNow(tx)))) {
            return { status: 200, data: toExportDto(current) }
        }
        if (current) await tx.$executeRaw`UPDATE "AccountExport" SET state = 'EXPIRED', "updatedAt" = now() WHERE id = ${current.id}::uuid`
        const now = await dbNow(tx)
        const created = await tx.accountExport.create({
            data: { ownerId: user.id, ownerIdentityKey: user.identityKey, requestAuthVersion: user.authVersion, createdAt: now },
            select: { id: true }
        })
        await enqueueJob(tx, { kind: "GENERATE_EXPORT", exportId: created.id }, { dedupeKey: jobKeys.export(created.id), resourceKey: created.id })
        const rows = await tx.$queryRaw<ExportRow[]>`SELECT ${EXPORT_COLUMNS} FROM "AccountExport" WHERE id = ${created.id}::uuid`
        return { status: 202, data: toExportDto(rows[0]) }
    })
}

export async function listExports(principal: Principal, query: { cursor?: string; limit: number }) {
    const scope = { kind: "exports", filter: "", viewer: principal.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const after = position ? Prisma.sql`AND ("createdAt", id) < (${new Date(String(position[0]))}::timestamptz, ${String(position[1])}::uuid)` : Prisma.empty
    const rows = await db().$queryRaw<ExportRow[]>`
        SELECT ${EXPORT_COLUMNS} FROM "AccountExport" WHERE "ownerId" = ${principal.user.id} ${after}
        ORDER BY "createdAt" DESC, id DESC LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.createdAt.toISOString(), row.id])
    return { items: page.items.map(toExportDto), nextCursor: page.nextCursor }
}

export async function getExport(principal: Principal, exportId: string): Promise<ExportDto> {
    const rows = await db().$queryRaw<ExportRow[]>`
        SELECT ${EXPORT_COLUMNS} FROM "AccountExport" WHERE id = ${exportId}::uuid AND "ownerId" = ${principal.user.id}`
    if (!rows[0]) throw new AppError("NOT_FOUND")
    return toExportDto(rows[0])
}

export async function downloadExport(principal: Principal, exportId: string, res: ServerResponse): Promise<void> {
    const found = await db().accountExport.findFirst({
        where: { id: exportId, ownerId: principal.user.id },
        select: { state: true, objectKey: true, byteSize: true, expiresAt: true, errorCode: true, readyAt: true }
    })
    if (!found) throw new AppError("NOT_FOUND")
    if (found.state === "QUEUED" || found.state === "RUNNING") throw new AppError("OPERATION_PENDING")
    if (found.state === "FAILED" && found.errorCode === "EXPORT_TOO_LARGE") throw new AppError("EXPORT_TOO_LARGE")
    if (found.state !== "READY" || !found.objectKey || !found.expiresAt || found.expiresAt.getTime() <= Date.now()) throw new AppError("NOT_FOUND")
    const object = await mediaStore().get(found.objectKey)
    if (!object) throw new AppError("NOT_FOUND")
    const date = (found.readyAt ?? new Date()).toISOString().slice(0, 10)
    res.statusCode = 200
    res.setHeader("Content-Type", "application/zip")
    res.setHeader("Content-Disposition", `attachment; filename="mingrove-export-${date}.zip"`)
    res.setHeader("Content-Length", String(object.size || found.byteSize || 0))
    res.setHeader("Cache-Control", "private, no-store")
    await pipeline(object.stream, res)
}

export async function ownChallengeView(challenge: ChallengePrincipal) {
    return challengeView(db(), {
        userId: challenge.user.id, purpose: challenge.purpose, factorVerified: challenge.factorVerified,
        expiresAt: challenge.expiresAt, csrfToken: challenge.csrfToken
    })
}
