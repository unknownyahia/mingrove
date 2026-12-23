import type { MemberPrincipal } from "../auth/principal"
import { decodeCursor, pageOf } from "../cursor"
import { db, Prisma } from "../db/prisma"
import { withTransaction } from "../db/transaction"
import { AppError } from "../errors"
import { imageRefs, type MemberSummary, toSummary } from "../members/dto"
import { accountVisible, noBlockBetween } from "../policy"
import { signalInbox } from "../social/events"

// V2 notification inbox and preferences (MINGROVE section 6.8). The durable
// table is the source of truth; every read applies current visibility.

export interface NotificationDto {
    id: string
    kind: "LIKE" | "COMMENT" | "FOLLOW"
    actor: MemberSummary
    postId: number | null
    commentId: number | null
    occurredAt: string
    readAt: string | null
}

// Visible notifications of the recipient: not withdrawn or suppressed, actor
// visible and unblocked, not muted, and the post (if any) still visible.
function visibleTo(recipientId: number): Prisma.Sql {
    return Prisma.sql`n."recipientId" = ${recipientId} AND n."withdrawnAt" IS NULL AND n."suppressedAt" IS NULL
        AND ${accountVisible("a")} AND ${noBlockBetween(recipientId, "a.id")}
        AND NOT EXISTS (SELECT 1 FROM "Mute" m WHERE m."muterId" = ${recipientId} AND m."mutedId" = a.id)
        AND (n."postId" IS NULL OR EXISTS (
            SELECT 1 FROM "Post" p JOIN "User" pa ON pa.id = p."authorId"
            WHERE p.id = n."postId" AND p.moderation = 'VISIBLE' AND ${accountVisible("pa")}))
        AND (n."commentId" IS NULL OR EXISTS (SELECT 1 FROM "Comment" c WHERE c.id = n."commentId" AND c.moderation = 'VISIBLE'))`
}

export async function unreadCount(recipientId: number): Promise<number> {
    const rows = await db().$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS count FROM "Notification" n JOIN "User" a ON a.id = n."actorId"
        WHERE ${visibleTo(recipientId)} AND n."readAt" IS NULL`
    return rows[0]?.count ?? 0
}

export async function listNotifications(member: MemberPrincipal, query: { filter?: "all" | "unread"; cursor?: string; limit: number }) {
    const recipientId = member.user.id
    const filter = query.filter ?? "all"
    const scope = { kind: "notifications", filter, viewer: member.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const unreadOnly = filter === "unread" ? Prisma.sql`AND n."readAt" IS NULL` : Prisma.empty
    const after = position ? Prisma.sql`AND (n."occurredAt", n.id) < (${new Date(String(position[0]))}::timestamptz, ${String(position[1])}::uuid)` : Prisma.empty
    const rows = await db().$queryRaw<Array<{ id: string; kind: NotificationDto["kind"]; postId: number | null; commentId: number | null; occurredAt: Date; readAt: Date | null; actorId: number; username: string; displayName: string; avatarAssetId: string | null }>>`
        SELECT n.id::text AS id, n.kind::text AS kind, n."postId", n."commentId", n."occurredAt", n."readAt",
               a.id AS "actorId", a.username, a."displayName", a."avatarAssetId"::text AS "avatarAssetId"
        FROM "Notification" n JOIN "User" a ON a.id = n."actorId"
        WHERE ${visibleTo(recipientId)} ${unreadOnly} ${after}
        ORDER BY n."occurredAt" DESC, n.id DESC LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.occurredAt.toISOString(), row.id])
    const images = await imageRefs(db(), page.items.map(row => row.avatarAssetId))
    const items: NotificationDto[] = page.items.map(row => ({
        id: row.id,
        kind: row.kind,
        actor: toSummary({ id: row.actorId, username: row.username, displayName: row.displayName, avatarAssetId: row.avatarAssetId }, images),
        postId: row.postId,
        commentId: row.commentId,
        occurredAt: row.occurredAt.toISOString(),
        readAt: row.readAt ? row.readAt.toISOString() : null
    }))
    return { items, unreadCount: await unreadCount(recipientId), nextCursor: page.nextCursor }
}

export async function markRead(member: MemberPrincipal, notificationId: string) {
    const updated = await db().$executeRaw`
        UPDATE "Notification" SET "readAt" = COALESCE("readAt", now()), "updatedAt" = now()
        WHERE id = ${notificationId}::uuid AND "recipientId" = ${member.user.id}`
    if (!updated) throw new AppError("NOT_FOUND")
    return { read: true as const, unreadCount: await unreadCount(member.user.id) }
}

export async function markAllRead(member: MemberPrincipal) {
    await db().$executeRaw`UPDATE "Notification" SET "readAt" = now(), "updatedAt" = now() WHERE "recipientId" = ${member.user.id} AND "readAt" IS NULL`
    return { read: true as const, unreadCount: await unreadCount(member.user.id) }
}

export interface NotificationPreferences {
    likes: boolean
    comments: boolean
    follows: boolean
    pauseAll: boolean
}

const DEFAULTS: NotificationPreferences = { likes: true, comments: true, follows: true, pauseAll: false }

export async function getPreferences(member: MemberPrincipal): Promise<NotificationPreferences> {
    const row = await db().notificationPreference.findUnique({ where: { userId: member.user.id }, select: { likes: true, comments: true, follows: true, pauseAll: true } })
    return row ?? DEFAULTS
}

// Turning a kind off (or pausing all) suppresses the unread ones of that kind.
export async function updatePreferences(member: MemberPrincipal, change: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
    const userId = member.user.id
    return withTransaction(async tx => {
        const current = (await tx.notificationPreference.findUnique({ where: { userId } })) ?? DEFAULTS
        const next = { likes: change.likes ?? current.likes, comments: change.comments ?? current.comments, follows: change.follows ?? current.follows, pauseAll: change.pauseAll ?? current.pauseAll }
        await tx.notificationPreference.upsert({ where: { userId }, create: { userId, ...next }, update: next })
        const disabled: string[] = []
        if (next.pauseAll) disabled.push("LIKE", "COMMENT", "FOLLOW")
        else {
            if (!next.likes) disabled.push("LIKE")
            if (!next.comments) disabled.push("COMMENT")
            if (!next.follows) disabled.push("FOLLOW")
        }
        if (disabled.length) {
            await tx.$executeRaw`
                UPDATE "Notification" SET "suppressedAt" = now(), "updatedAt" = now()
                WHERE "recipientId" = ${userId} AND "readAt" IS NULL AND "suppressedAt" IS NULL AND kind::text = ANY(${disabled}::text[])`
            await signalInbox(tx, userId)
        }
        return next
    })
}
