import { getConfig } from "../config"
import { type Bytes, hmac } from "../crypto"
import { decodeCursor, pageOf } from "../cursor"
import { db, Prisma } from "../db/prisma"
import { dbNow, type Tx } from "../db/transaction"

// Minimized audit records (MINGROVE section 6.4): action, restricted actor and
// target references, reason and time, kept for 365 days. The pseudonymous
// actor reference survives the actor's account deletion.

export const AUDIT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000

export function pseudonym(identityKey: string): Bytes {
    return hmac(getConfig().AUDIT_HMAC_KEY, `audit-actor:${identityKey}`)
}

export interface AuditInput {
    actor: { id: number; identityKey: string } | null
    action: string
    targetKind: string
    targetRef: string
    reason?: string | null
    reportId?: string | null
    operationKey?: string | null
    details?: Record<string, unknown> | null
}

export async function writeAudit(tx: Tx, input: AuditInput): Promise<string> {
    const now = await dbNow(tx)
    const row = await tx.moderationAction.create({
        data: {
            actorId: input.actor?.id ?? null,
            actorRef: input.actor ? pseudonym(input.actor.identityKey) : null,
            reportId: input.reportId ?? null,
            operationKey: input.operationKey ?? null,
            action: input.action,
            targetKind: input.targetKind,
            targetRef: input.targetRef.slice(0, 128),
            reason: input.reason ?? null,
            details: (input.details ?? undefined) as Prisma.InputJsonValue | undefined,
            retentionUntil: new Date(now.getTime() + AUDIT_RETENTION_MS),
            createdAt: now
        },
        select: { id: true }
    })
    return row.id
}

export interface AuditDto {
    id: string
    actor: { label: string; ref: string | null }
    action: string
    targetKind: string
    targetRef: string
    reason: string | null
    reportId: string | null
    createdAt: string
}

export async function listAudit(viewerKey: string, query: { action?: string; targetKind?: string; cursor?: string; limit: number }) {
    const scope = { kind: "audit", filter: `action=${query.action ?? ""};target=${query.targetKind ?? ""}`, viewer: viewerKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`]
    if (query.action) conditions.push(Prisma.sql`m.action = ${query.action}`)
    if (query.targetKind) conditions.push(Prisma.sql`m."targetKind" = ${query.targetKind}`)
    if (position) conditions.push(Prisma.sql`(m."createdAt", m.id) < (${new Date(String(position[0]))}::timestamptz, ${String(position[1])}::uuid)`)
    const rows = await db().$queryRaw<Array<{ id: string; actorId: number | null; actorRef: Uint8Array | null; username: string | null; role: string | null; action: string; targetKind: string; targetRef: string; reason: string | null; reportId: string | null; createdAt: Date }>>`
        SELECT m.id::text AS id, m."actorId", m."actorRef", u.username, u.role::text AS role, m.action, m."targetKind", m."targetRef", m.reason,
               m."reportId"::text AS "reportId", m."createdAt"
        FROM "ModerationAction" m LEFT JOIN "User" u ON u.id = m."actorId"
        WHERE ${Prisma.join(conditions, " AND ")}
        ORDER BY m."createdAt" DESC, m.id DESC LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.createdAt.toISOString(), row.id])
    const items: AuditDto[] = page.items.map(row => ({
        id: row.id,
        actor: {
            label: row.username ? `@${row.username}` : row.actorRef ? "Former staff member" : "System",
            ref: row.actorRef ? Buffer.from(row.actorRef).toString("hex").slice(0, 16) : null
        },
        action: row.action,
        targetKind: row.targetKind,
        targetRef: row.targetRef,
        reason: row.reason,
        reportId: row.reportId,
        createdAt: row.createdAt.toISOString()
    }))
    return { items, nextCursor: page.nextCursor }
}
