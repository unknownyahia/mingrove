import { decodeCursor, pageOf } from "../cursor"
import { db, Prisma } from "../db/prisma"
import { dbNow, isEligibleMember, lockComment, lockPair, sharePost, shareMembers, withTransaction } from "../db/transaction"
import { AppError } from "../errors"
import { type IdempotencyContext, recordReceipt, runIdempotent } from "../idempotency"
import type { MemberPrincipal } from "../auth/principal"
import { accountVisible, noBlockBetween } from "../policy"
import { appendJournal, journalScope } from "../privacyJournal"
import { loadComments, type CommentDto } from "../posts/dto"
import { visiblePostIds } from "../posts/service"
import { notify, recordActivity, withdraw } from "../social/events"

// CommentService (MINGROVE section 6.2): ascending thread order, creation with
// shared member locks and the member-pair lock, deletion by the comment's
// author or the post's author.

export async function listComments(member: MemberPrincipal, postId: number, query: { cursor?: string; limit: number }) {
    const viewerId = member.user.id
    if (!(await visiblePostIds(db(), viewerId, [postId])).has(postId)) throw new AppError("NOT_FOUND")
    const scope = { kind: "comments", filter: `post=${postId}`, viewer: member.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const after = position ? Prisma.sql`AND (c."createdAt", c.id) > (${new Date(String(position[0]))}::timestamptz, ${Number(position[1])}::int)` : Prisma.empty
    const rows = await db().$queryRaw<{ id: number; createdAt: Date }[]>`
        SELECT c.id, c."createdAt" FROM "Comment" c JOIN "User" u ON u.id = c."authorId"
        WHERE c."postId" = ${postId} AND c.moderation = 'VISIBLE' AND ${accountVisible("u")} AND ${noBlockBetween(viewerId, "u.id")} ${after}
        ORDER BY c."createdAt" ASC, c.id ASC
        LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.createdAt.toISOString(), row.id])
    return { items: await loadComments(db(), viewerId, page.items.map(row => row.id)), nextCursor: page.nextCursor }
}

async function getComment(member: MemberPrincipal, commentId: number): Promise<CommentDto> {
    const viewerId = member.user.id
    const rows = await db().$queryRaw<{ postId: number }[]>`
        SELECT c."postId" FROM "Comment" c JOIN "User" u ON u.id = c."authorId"
        WHERE c.id = ${commentId} AND c.moderation = 'VISIBLE' AND ${accountVisible("u")} AND ${noBlockBetween(viewerId, "u.id")}`
    if (!rows[0] || !(await visiblePostIds(db(), viewerId, [rows[0].postId])).has(rows[0].postId)) throw new AppError("NOT_FOUND")
    const [comment] = await loadComments(db(), viewerId, [commentId])
    if (!comment) throw new AppError("NOT_FOUND")
    return comment
}

export async function createComment(member: MemberPrincipal, input: { postId: number; content: string }, idempotency: IdempotencyContext): Promise<{ status: number; data: CommentDto }> {
    const viewerId = member.user.id
    return runIdempotent(idempotency, {
        create: async context => {
            const commentId = await withTransaction(async tx => {
                const target = await tx.post.findUnique({ where: { id: input.postId }, select: { authorId: true } })
                if (!target) throw new AppError("NOT_FOUND")
                const members = await shareMembers(tx, [viewerId, target.authorId])
                if (!isEligibleMember(members.get(viewerId))) throw new AppError("ACCOUNT_RESTRICTED")
                await lockPair(tx, viewerId, target.authorId)
                const post = await sharePost(tx, input.postId)
                if (!post || post.authorId !== target.authorId || !(await visiblePostIds(tx, viewerId, [input.postId])).has(input.postId)) {
                    throw new AppError("NOT_FOUND")
                }
                const now = await dbNow(tx)
                const comment = await tx.comment.create({
                    data: { postId: input.postId, authorId: viewerId, content: input.content, createdAt: now },
                    select: { id: true, resourceKey: true }
                })
                await notify(tx, { kind: "COMMENT", recipientId: post.authorId, actorId: viewerId, targetKey: comment.resourceKey, postId: post.id, commentId: comment.id, sourceId: comment.id })
                await recordActivity(tx, "COMMENT_CREATED", { actorId: viewerId, recipientId: post.authorId, subjectKey: comment.resourceKey })
                await recordReceipt(tx, context, `comment:${comment.id}`, 201)
                return comment.id
            })
            return { status: 201, data: await getComment(member, commentId) }
        },
        replay: async receipt => ({ status: receipt.httpStatus, data: await getComment(member, Number(receipt.resourceRef?.split(":")[1])) })
    })
}

export async function deleteComment(member: MemberPrincipal, commentId: number): Promise<{ deleted: true; id: number }> {
    const viewerId = member.user.id
    await withTransaction(async tx => {
        const found = await tx.comment.findUnique({ where: { id: commentId }, select: { postId: true, authorId: true, post: { select: { authorId: true } } } })
        if (!found) throw new AppError("NOT_FOUND")
        const members = await shareMembers(tx, [viewerId, found.authorId, found.post.authorId])
        if (!isEligibleMember(members.get(viewerId))) throw new AppError("ACCOUNT_RESTRICTED")
        await sharePost(tx, found.postId)
        const comment = await lockComment(tx, commentId)
        if (!comment) throw new AppError("NOT_FOUND")
        const allowed = comment.authorId === viewerId || found.post.authorId === viewerId
        if (!allowed) {
            const visible = await tx.$queryRaw<{ ok: boolean }[]>`
                SELECT (c.moderation = 'VISIBLE' AND ${accountVisible("u")} AND ${noBlockBetween(viewerId, "u.id")}) AS ok
                FROM "Comment" c JOIN "User" u ON u.id = c."authorId" WHERE c.id = ${commentId}`
            const postVisible = (await visiblePostIds(tx, viewerId, [found.postId])).has(found.postId)
            throw new AppError(visible[0]?.ok && postVisible ? "FORBIDDEN" : "NOT_FOUND")
        }
        await withdraw(tx, "COMMENT", commentId)
        await tx.comment.delete({ where: { id: commentId } })
        await appendJournal(tx, journalScope.comment(comment.resourceKey), "CONTENT_STATE", { state: "DELETED", by: "member" })
        await recordActivity(tx, "COMMENT_DELETED", { actorId: viewerId, subjectKey: comment.resourceKey })
    })
    return { deleted: true, id: commentId }
}
