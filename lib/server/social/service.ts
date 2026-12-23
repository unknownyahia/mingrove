import { decodeCursor, pageOf } from "../cursor"
import { db, Prisma } from "../db/prisma"
import { isEligibleMember, lockPair, type LockedMember, sharePost, shareMembers, type Tx, withTransaction } from "../db/transaction"
import { AppError } from "../errors"
import type { MemberPrincipal } from "../auth/principal"
import { loadPosts } from "../posts/dto"
import { visiblePostIds } from "../posts/service"
import { isVisibleAccount } from "../policy"
import { appendJournal, journalScope } from "../privacyJournal"
import { notify, recordActivity, suppressBetween, withdraw } from "./events"

// SocialService (MINGROVE sections 6.2 and 6.4): desired-state relationship
// writes under the D-01 lock order, plus the own safety lists.

function requireActor(members: Map<number, LockedMember>, actorId: number) {
    if (!isEligibleMember(members.get(actorId))) throw new AppError("ACCOUNT_RESTRICTED")
}

async function blockedEitherWay(tx: Tx, a: number, b: number): Promise<boolean> {
    const rows = await tx.$queryRaw<{ blocked: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM "Block" WHERE ("blockerId" = ${a} AND "blockedId" = ${b}) OR ("blockerId" = ${b} AND "blockedId" = ${a})) AS blocked`
    return rows[0]?.blocked === true
}

// --------------------------------------------------------------------- likes

async function visibleLikeCount(tx: Tx, viewerId: number, postId: number) {
    const [post] = await loadPosts(tx, viewerId, [postId])
    return post?.counts.likes ?? 0
}

async function likeTransaction(member: MemberPrincipal, postId: number, liked: boolean) {
    const viewerId = member.user.id
    return withTransaction(async tx => {
        const target = await tx.post.findUnique({ where: { id: postId }, select: { authorId: true } })
        if (!target) throw new AppError("NOT_FOUND")
        const members = await shareMembers(tx, [viewerId, target.authorId])
        requireActor(members, viewerId)
        await lockPair(tx, viewerId, target.authorId)
        const post = await sharePost(tx, postId)
        if (!post || !(await visiblePostIds(tx, viewerId, [postId])).has(postId)) throw new AppError("NOT_FOUND")
        if (liked) {
            const inserted = await tx.$queryRaw<{ id: number }[]>`
                INSERT INTO "Like" ("userId", "postId") VALUES (${viewerId}, ${postId}) ON CONFLICT ("userId", "postId") DO NOTHING RETURNING id`
            if (inserted[0]) {
                await notify(tx, { kind: "LIKE", recipientId: post.authorId, actorId: viewerId, targetKey: post.resourceKey, postId, sourceId: inserted[0].id })
                await recordActivity(tx, "LIKE_ADDED", { actorId: viewerId, recipientId: post.authorId, subjectKey: post.resourceKey })
            }
        } else {
            const removed = await tx.$queryRaw<{ id: number }[]>`DELETE FROM "Like" WHERE "userId" = ${viewerId} AND "postId" = ${postId} RETURNING id`
            if (removed[0]) {
                await withdraw(tx, "LIKE", removed[0].id)
                await recordActivity(tx, "LIKE_REMOVED", { actorId: viewerId, recipientId: post.authorId, subjectKey: post.resourceKey })
            }
        }
        return { liked, likeCount: await visibleLikeCount(tx, viewerId, postId) }
    })
}

export const setLike = (member: MemberPrincipal, postId: number) => likeTransaction(member, postId, true)
export const clearLike = (member: MemberPrincipal, postId: number) => likeTransaction(member, postId, false)

// ------------------------------------------------------------------- follows

async function lockRelationship(tx: Tx, member: MemberPrincipal, targetId: number) {
    const viewerId = member.user.id
    if (targetId === viewerId) throw new AppError("VALIDATION_ERROR", { fields: { targetId: "Choose another member." } })
    const members = await shareMembers(tx, [viewerId, targetId])
    requireActor(members, viewerId)
    await lockPair(tx, viewerId, targetId)
    return members.get(targetId) ?? null
}

export async function setFollow(member: MemberPrincipal, targetId: number) {
    const viewerId = member.user.id
    return withTransaction(async tx => {
        const target = await lockRelationship(tx, member, targetId)
        if (!target || !isVisibleAccount(target) || (await blockedEitherWay(tx, viewerId, targetId))) throw new AppError("NOT_FOUND")
        const inserted = await tx.$queryRaw<{ id: number }[]>`
            INSERT INTO "Follow" ("followerId", "followingId") VALUES (${viewerId}, ${targetId})
            ON CONFLICT ("followerId", "followingId") DO NOTHING RETURNING id`
        if (inserted[0]) {
            await notify(tx, { kind: "FOLLOW", recipientId: targetId, actorId: viewerId, targetKey: target.identityKey, sourceId: inserted[0].id })
            await recordActivity(tx, "FOLLOW_ADDED", { actorId: viewerId, recipientId: targetId })
        }
        return { following: true }
    })
}

export async function clearFollow(member: MemberPrincipal, targetId: number) {
    const viewerId = member.user.id
    return withTransaction(async tx => {
        const target = await lockRelationship(tx, member, targetId)
        if (!target) throw new AppError("NOT_FOUND")
        const removed = await tx.$queryRaw<{ id: number }[]>`
            DELETE FROM "Follow" WHERE "followerId" = ${viewerId} AND "followingId" = ${targetId} RETURNING id`
        if (removed[0]) {
            await withdraw(tx, "FOLLOW", removed[0].id)
            await recordActivity(tx, "FOLLOW_REMOVED", { actorId: viewerId, recipientId: targetId })
        } else if (!isVisibleAccount(target) || (await blockedEitherWay(tx, viewerId, targetId))) {
            throw new AppError("NOT_FOUND")
        }
        return { following: false }
    })
}

// -------------------------------------------------------------------- blocks

// Blocks remove both follows and are journaled (D-11). Also used by reports.
export async function applyBlock(tx: Tx, actor: { id: number; identityKey: string }, target: { id: number; identityKey: string }) {
    const inserted = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "Block" ("blockerId", "blockedId") VALUES (${actor.id}, ${target.id})
        ON CONFLICT ("blockerId", "blockedId") DO NOTHING RETURNING id`
    const follows = await tx.$queryRaw<{ id: number; followerId: number; followingId: number }[]>`
        DELETE FROM "Follow" WHERE ("followerId" = ${actor.id} AND "followingId" = ${target.id})
                                OR ("followerId" = ${target.id} AND "followingId" = ${actor.id})
        RETURNING id, "followerId", "followingId"`
    for (const follow of follows) {
        await withdraw(tx, "FOLLOW", follow.id)
        await recordActivity(tx, "FOLLOW_REMOVED", { actorId: follow.followerId, recipientId: follow.followingId })
    }
    if (inserted[0]) {
        await suppressBetween(tx, actor.id, target.id)
        await appendJournal(tx, journalScope.block(actor.identityKey, target.identityKey), "BLOCK_STATE", { blocked: true, by: "member" })
    }
}

export async function setBlock(member: MemberPrincipal, targetId: number) {
    const viewerId = member.user.id
    return withTransaction(async tx => {
        const target = await lockRelationship(tx, member, targetId)
        if (!target) throw new AppError("NOT_FOUND")
        const existing = await tx.block.findUnique({ where: { blockerId_blockedId: { blockerId: viewerId, blockedId: targetId } }, select: { id: true } })
        // Blocking someone you cannot see would confirm their existence.
        if (!existing && !isVisibleAccount(target)) throw new AppError("NOT_FOUND")
        if (!existing) {
            const reverse = await tx.block.findUnique({ where: { blockerId_blockedId: { blockerId: targetId, blockedId: viewerId } }, select: { id: true } })
            if (reverse) throw new AppError("NOT_FOUND")
        }
        await applyBlock(tx, { id: viewerId, identityKey: member.user.identityKey }, target)
        return { blocked: true as const }
    })
}

export async function clearBlock(member: MemberPrincipal, targetId: number) {
    const viewerId = member.user.id
    return withTransaction(async tx => {
        const target = await lockRelationship(tx, member, targetId)
        if (!target) throw new AppError("NOT_FOUND")
        const removed = await tx.$queryRaw<{ id: number }[]>`
            DELETE FROM "Block" WHERE "blockerId" = ${viewerId} AND "blockedId" = ${targetId} RETURNING id`
        if (removed[0]) {
            await appendJournal(tx, journalScope.block(member.user.identityKey, target.identityKey), "BLOCK_STATE", { blocked: false, by: "member" })
        } else if (!isVisibleAccount(target)) {
            throw new AppError("NOT_FOUND")
        }
        return { blocked: false as const }
    })
}

// --------------------------------------------------------------------- mutes

export async function setMute(member: MemberPrincipal, targetId: number) {
    const viewerId = member.user.id
    return withTransaction(async tx => {
        if (targetId === viewerId) throw new AppError("VALIDATION_ERROR", { fields: { targetId: "Choose another member." } })
        const members = await shareMembers(tx, [viewerId, targetId])
        requireActor(members, viewerId)
        const target = members.get(targetId)
        const existing = await tx.mute.findUnique({ where: { muterId_mutedId: { muterId: viewerId, mutedId: targetId } }, select: { id: true } })
        if (!existing && (!target || !isVisibleAccount(target) || (await blockedEitherWay(tx, viewerId, targetId)))) throw new AppError("NOT_FOUND")
        await tx.$executeRaw`INSERT INTO "Mute" ("muterId", "mutedId") VALUES (${viewerId}, ${targetId}) ON CONFLICT ("muterId", "mutedId") DO NOTHING`
        return { muted: true as const }
    })
}

export async function clearMute(member: MemberPrincipal, targetId: number) {
    const viewerId = member.user.id
    return withTransaction(async tx => {
        const members = await shareMembers(tx, [viewerId, targetId])
        requireActor(members, viewerId)
        const removed = await tx.$executeRaw`DELETE FROM "Mute" WHERE "muterId" = ${viewerId} AND "mutedId" = ${targetId}`
        const target = members.get(targetId)
        if (!removed && (!target || !isVisibleAccount(target))) throw new AppError("NOT_FOUND")
        return { muted: false as const }
    })
}

// ------------------------------------------------------------- safety lists

export interface SafetyListItem {
    id: number
    username: string | null
    displayName: string | null
    createdAt: string
}

async function safetyList(member: MemberPrincipal, table: "Block" | "Mute", query: { cursor?: string; limit: number }) {
    const viewerId = member.user.id
    const scope = { kind: table === "Block" ? "blocks" : "mutes", filter: "", viewer: member.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const actor = table === "Block" ? Prisma.raw(`"blockerId"`) : Prisma.raw(`"muterId"`)
    const subject = table === "Block" ? Prisma.raw(`"blockedId"`) : Prisma.raw(`"mutedId"`)
    const after = position ? Prisma.sql`AND (r."createdAt", r.id) < (${new Date(String(position[0]))}::timestamptz, ${Number(position[1])}::int)` : Prisma.empty
    const rows = await db().$queryRaw<Array<{ rowId: number; createdAt: Date; userId: number; username: string; displayName: string; visible: boolean }>>`
        SELECT r.id AS "rowId", r."createdAt", u.id AS "userId", u.username, u."displayName",
               (u.lifecycle = 'ACTIVE' AND u.moderation = 'CLEAR' AND u."emailVerifiedAt" IS NOT NULL) AS visible
        FROM ${Prisma.raw(`"${table}"`)} r JOIN "User" u ON u.id = r.${subject}
        WHERE r.${actor} = ${viewerId} ${after}
        ORDER BY r."createdAt" DESC, r.id DESC LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.createdAt.toISOString(), row.rowId])
    const items: SafetyListItem[] = page.items.map(row => ({
        id: row.userId,
        username: row.visible ? row.username : null,
        displayName: row.visible ? row.displayName : null,
        createdAt: row.createdAt.toISOString()
    }))
    return { items, nextCursor: page.nextCursor }
}

export const listBlocks = (member: MemberPrincipal, query: { cursor?: string; limit: number }) => safetyList(member, "Block", query)
export const listMutes = (member: MemberPrincipal, query: { cursor?: string; limit: number }) => safetyList(member, "Mute", query)

// ------------------------------------------------------------ bookmarks (V2)

export async function saveBookmark(member: MemberPrincipal, postId: number) {
    const viewerId = member.user.id
    return withTransaction(async tx => {
        const members = await shareMembers(tx, [viewerId])
        requireActor(members, viewerId)
        const post = await sharePost(tx, postId)
        if (!post || !(await visiblePostIds(tx, viewerId, [postId])).has(postId)) throw new AppError("NOT_FOUND")
        await tx.$executeRaw`INSERT INTO "Bookmark" ("userId", "postId") VALUES (${viewerId}, ${postId}) ON CONFLICT ("userId", "postId") DO NOTHING`
        return { saved: true as const }
    })
}

export async function removeBookmark(member: MemberPrincipal, postId: number) {
    const viewerId = member.user.id
    const removed = await db().$executeRaw`DELETE FROM "Bookmark" WHERE "userId" = ${viewerId} AND "postId" = ${postId}`
    if (!removed && !(await visiblePostIds(db(), viewerId, [postId])).has(postId)) throw new AppError("NOT_FOUND")
    return { saved: false as const }
}

export async function listBookmarks(member: MemberPrincipal, query: { cursor?: string; limit: number }) {
    const viewerId = member.user.id
    const scope = { kind: "bookmarks", filter: "", viewer: member.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const after = position ? Prisma.sql`AND (b."createdAt", b.id) < (${new Date(String(position[0]))}::timestamptz, ${Number(position[1])}::int)` : Prisma.empty
    // Saved items still follow current visibility: hidden or blocked posts drop out.
    const rows = await db().$queryRaw<Array<{ id: number; postId: number; createdAt: Date }>>`
        SELECT b.id, b."postId", b."createdAt" FROM "Bookmark" b
        JOIN "Post" p ON p.id = b."postId" JOIN "User" u ON u.id = p."authorId"
        WHERE b."userId" = ${viewerId} AND p.moderation = 'VISIBLE'
          AND u.lifecycle = 'ACTIVE' AND u.moderation = 'CLEAR' AND u."emailVerifiedAt" IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM "Block" blk WHERE (blk."blockerId" = ${viewerId} AND blk."blockedId" = u.id) OR (blk."blockedId" = ${viewerId} AND blk."blockerId" = u.id))
          ${after}
        ORDER BY b."createdAt" DESC, b.id DESC LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.createdAt.toISOString(), row.id])
    return { items: await loadPosts(db(), viewerId, page.items.map(row => row.postId)), nextCursor: page.nextCursor }
}
