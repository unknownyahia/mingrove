import type { MemberPrincipal } from "../auth/principal"
import { decodeCursor, pageOf } from "../cursor"
import { db, Prisma } from "../db/prisma"
import { dbNow, isEligibleMember, lockPair, shareMembers, type Tx, withTransaction } from "../db/transaction"
import { AppError } from "../errors"
import { accountVisible, noBlockBetween, pairAllowed } from "../policy"
import { applyBlock } from "../social/service"
import { nextStamp } from "../members/service"
import { AUDIT_RETENTION_MS, pseudonym, writeAudit } from "./audit"

// Reports (MINGROVE section 6.4): member reports with optional block, the
// staff queue and review with expectedUpdatedAt.

export type TargetKind = "USER" | "POST" | "COMMENT"
export type ReportReason = "HARASSMENT" | "SPAM" | "HATE_OR_ABUSE" | "INAPPROPRIATE_CONTENT" | "IMPERSONATION" | "OTHER"

interface ResolvedTarget {
    key: string
    memberId: number
    memberKey: string
}

// The reporter must be able to see the target; nothing about a hidden target leaks.
async function resolveVisibleTarget(tx: Tx, viewerId: number, kind: TargetKind, id: number): Promise<ResolvedTarget> {
    let rows: ResolvedTarget[]
    if (kind === "USER") {
        rows = await tx.$queryRaw<ResolvedTarget[]>`
            SELECT u."identityKey"::text AS key, u.id AS "memberId", u."identityKey"::text AS "memberKey" FROM "User" u
            WHERE u.id = ${id} AND u.id <> ${viewerId} AND ${pairAllowed(viewerId, "u")}`
    } else if (kind === "POST") {
        rows = await tx.$queryRaw<ResolvedTarget[]>`
            SELECT p."resourceKey"::text AS key, u.id AS "memberId", u."identityKey"::text AS "memberKey" FROM "Post" p JOIN "User" u ON u.id = p."authorId"
            WHERE p.id = ${id} AND p.moderation = 'VISIBLE' AND p."authorId" <> ${viewerId} AND ${pairAllowed(viewerId, "u")}`
    } else {
        rows = await tx.$queryRaw<ResolvedTarget[]>`
            SELECT c."resourceKey"::text AS key, u.id AS "memberId", u."identityKey"::text AS "memberKey"
            FROM "Comment" c JOIN "User" u ON u.id = c."authorId" JOIN "Post" p ON p.id = c."postId" JOIN "User" pa ON pa.id = p."authorId"
            WHERE c.id = ${id} AND c.moderation = 'VISIBLE' AND p.moderation = 'VISIBLE' AND c."authorId" <> ${viewerId}
              AND ${pairAllowed(viewerId, "u")} AND ${accountVisible("pa")} AND ${noBlockBetween(viewerId, "pa.id")}`
    }
    if (!rows[0]) throw new AppError("NOT_FOUND")
    return rows[0]
}

export interface CreateReportInput {
    targetKind: TargetKind
    targetId: number
    reason: ReportReason
    explanation?: string
    blockTarget?: boolean
}

export async function createReport(member: MemberPrincipal, input: CreateReportInput): Promise<{ status: number; data: { reportId: string; state: "PENDING" | "IN_REVIEW" } }> {
    const reporterId = member.user.id
    return withTransaction(async tx => {
        const preview = await resolveVisibleTarget(tx, reporterId, input.targetKind, input.targetId)
        const members = await shareMembers(tx, [reporterId, preview.memberId])
        if (!isEligibleMember(members.get(reporterId))) throw new AppError("ACCOUNT_RESTRICTED")
        if (input.blockTarget) await lockPair(tx, reporterId, preview.memberId)
        const target = await resolveVisibleTarget(tx, reporterId, input.targetKind, input.targetId)
        const open = await tx.report.findFirst({
            where: { reporterId, targetKind: input.targetKind, targetKey: target.key, state: { in: ["PENDING", "IN_REVIEW"] } },
            select: { id: true, state: true }
        })
        if (input.blockTarget) {
            await applyBlock(tx, { id: reporterId, identityKey: member.user.identityKey }, { id: target.memberId, identityKey: target.memberKey })
        }
        if (open) return { status: 200, data: { reportId: open.id, state: open.state as "PENDING" } }
        const now = await dbNow(tx)
        const report = await tx.report.create({
            data: {
                reporterId, reporterRef: pseudonym(member.user.identityKey), targetKind: input.targetKind, targetKey: target.key,
                reason: input.reason, explanation: input.explanation || null, createdAt: now, updatedAt: now
            },
            select: { id: true }
        })
        return { status: 201, data: { reportId: report.id, state: "PENDING" as const } }
    })
}

export interface ReportDto {
    id: string
    targetKind: TargetKind
    target: { id: number | null; available: boolean; excerpt: string | null }
    reason: ReportReason
    explanation: string | null
    state: "PENDING" | "IN_REVIEW" | "RESOLVED" | "DISMISSED"
    reporter: { id: number | null; username: string | null } | null
    reviewer: { label: string } | null
    resolutionNote: string | null
    createdAt: string
    updatedAt: string
    resolvedAt: string | null
    capabilities: { canResolve: boolean; canDismiss: boolean; canHideTarget: boolean; canSuspendTarget: boolean }
}

interface ReportRow {
    id: string
    targetKind: TargetKind
    targetKey: string
    reason: ReportReason
    explanation: string | null
    state: ReportDto["state"]
    reporterId: number | null
    reporterUsername: string | null
    reviewerUsername: string | null
    reviewerDisplayName: string | null
    resolutionNote: string | null
    createdAt: Date
    updatedAt: Date
    resolvedAt: Date | null
    targetId: number | null
    targetExcerpt: string | null
    targetRole: string | null
}

const REPORT_SELECT = Prisma.sql`
    r.id::text AS id, r."targetKind"::text AS "targetKind", r."targetKey"::text AS "targetKey", r.reason::text AS reason, r.explanation,
    r.state::text AS state, r."reporterId", rep.username AS "reporterUsername", rev.username AS "reviewerUsername",
    rev."displayName" AS "reviewerDisplayName", r."resolutionNote", r."createdAt", r."updatedAt", r."resolvedAt",
    CASE r."targetKind" WHEN 'USER' THEN tu.id WHEN 'POST' THEN tp.id ELSE tc.id END AS "targetId",
    CASE r."targetKind" WHEN 'USER' THEN '@' || tu.username WHEN 'POST' THEN left(tp.content, 280) ELSE left(tc.content, 280) END AS "targetExcerpt",
    CASE r."targetKind" WHEN 'USER' THEN tu.role::text WHEN 'POST' THEN tpa.role::text ELSE tca.role::text END AS "targetRole"`

const REPORT_JOINS = Prisma.sql`
    FROM "Report" r
    LEFT JOIN "User" rep ON rep.id = r."reporterId"
    LEFT JOIN "User" rev ON rev.id = r."reviewerId"
    LEFT JOIN "User" tu ON r."targetKind" = 'USER' AND tu."identityKey" = r."targetKey"
    LEFT JOIN "Post" tp ON r."targetKind" = 'POST' AND tp."resourceKey" = r."targetKey"
    LEFT JOIN "User" tpa ON tpa.id = tp."authorId"
    LEFT JOIN "Comment" tc ON r."targetKind" = 'COMMENT' AND tc."resourceKey" = r."targetKey"
    LEFT JOIN "User" tca ON tca.id = tc."authorId"`

function toReportDto(row: ReportRow, actor: MemberPrincipal): ReportDto {
    const open = row.state === "PENDING" || row.state === "IN_REVIEW"
    const available = row.targetId !== null
    const actorIsAdmin = actor.user.role === "ADMIN"
    return {
        id: row.id,
        targetKind: row.targetKind,
        target: { id: row.targetId, available, excerpt: row.targetExcerpt },
        reason: row.reason,
        explanation: row.explanation,
        state: row.state,
        reporter: row.reporterId ? { id: row.reporterId, username: row.reporterUsername } : null,
        reviewer: row.reviewerUsername ? { label: (row.reviewerDisplayName ?? row.reviewerUsername).slice(0, 60) } : null,
        resolutionNote: row.resolutionNote,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
        capabilities: {
            canResolve: open,
            canDismiss: open,
            canHideTarget: available && row.targetKind !== "USER" && (actorIsAdmin || row.targetRole === "MEMBER"),
            canSuspendTarget: available && row.targetKind === "USER" && row.targetId !== actor.user.id && (actorIsAdmin || row.targetRole === "MEMBER")
        }
    }
}

export async function listReports(staff: MemberPrincipal, query: { state?: ReportDto["state"]; targetKind?: TargetKind; reason?: ReportReason; cursor?: string; limit: number }) {
    const scope = { kind: "reports", filter: `state=${query.state ?? ""};kind=${query.targetKind ?? ""};reason=${query.reason ?? ""}`, viewer: staff.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`]
    if (query.state) conditions.push(Prisma.sql`r.state = ${query.state}::"ReportState"`)
    if (query.targetKind) conditions.push(Prisma.sql`r."targetKind" = ${query.targetKind}::"ReportTarget"`)
    if (query.reason) conditions.push(Prisma.sql`r.reason = ${query.reason}::"ReportReason"`)
    if (position) conditions.push(Prisma.sql`(r."createdAt", r.id) > (${new Date(String(position[0]))}::timestamptz, ${String(position[1])}::uuid)`)
    const rows = await db().$queryRaw<ReportRow[]>`
        SELECT ${REPORT_SELECT} ${REPORT_JOINS}
        WHERE ${Prisma.join(conditions, " AND ")}
        ORDER BY r."createdAt" ASC, r.id ASC LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.createdAt.toISOString(), row.id])
    return { items: page.items.map(row => toReportDto(row, staff)), nextCursor: page.nextCursor }
}

export async function getReport(staff: MemberPrincipal, reportId: string, client: Tx | ReturnType<typeof db> = db()): Promise<ReportDto> {
    const rows = await client.$queryRaw<ReportRow[]>`SELECT ${REPORT_SELECT} ${REPORT_JOINS} WHERE r.id = ${reportId}::uuid`
    if (!rows[0]) throw new AppError("NOT_FOUND")
    return toReportDto(rows[0], staff)
}

export async function reviewReport(staff: MemberPrincipal, reportId: string, input: { state: "IN_REVIEW" | "RESOLVED" | "DISMISSED"; resolutionNote?: string; expectedUpdatedAt: Date }): Promise<ReportDto> {
    await withTransaction(async tx => {
        const rows = await tx.$queryRaw<Array<{ state: string; updatedAt: Date }>>`
            SELECT state::text AS state, "updatedAt" FROM "Report" WHERE id = ${reportId}::uuid FOR UPDATE`
        const report = rows[0]
        if (!report) throw new AppError("NOT_FOUND")
        if (report.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new AppError("STALE_VERSION")
        const open = report.state === "PENDING" || report.state === "IN_REVIEW"
        if (!open || (input.state === "IN_REVIEW" && report.state !== "PENDING")) throw new AppError("CONFLICT")
        const now = await dbNow(tx)
        const updatedAt = nextStamp(report.updatedAt, now)
        if (input.state === "IN_REVIEW") {
            await tx.$executeRaw`UPDATE "Report" SET state = 'IN_REVIEW', "reviewerId" = ${staff.user.id}, "updatedAt" = ${updatedAt} WHERE id = ${reportId}::uuid`
        } else {
            await tx.$executeRaw`
                UPDATE "Report" SET state = ${input.state}::"ReportState", "reviewerId" = ${staff.user.id}, "resolutionNote" = ${input.resolutionNote ?? null},
                       "resolvedAt" = ${now}, "retentionUntil" = ${new Date(now.getTime() + AUDIT_RETENTION_MS)}, "updatedAt" = ${updatedAt}
                WHERE id = ${reportId}::uuid`
        }
        await writeAudit(tx, {
            actor: staff.user, action: `REPORT_${input.state}`, targetKind: "report", targetRef: `report:${reportId}`,
            reason: input.resolutionNote ?? null, reportId
        })
    })
    return getReport(staff, reportId)
}
