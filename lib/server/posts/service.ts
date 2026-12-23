import { decodeCursor, pageOf } from "../cursor"
import { db, Prisma } from "../db/prisma"
import { dbNow, lockPost, shareMembers, isEligibleMember, type Tx, withTransaction } from "../db/transaction"
import { AppError } from "../errors"
import { type IdempotencyContext, recordReceipt, runIdempotent } from "../idempotency"
import { enqueueJob, jobKeys } from "../jobs"
import type { MemberPrincipal } from "../auth/principal"
import { accountVisible, noBlockBetween, notMuted, pairAllowed } from "../policy"
import { appendJournal, journalScope } from "../privacyJournal"
import { recordActivity } from "../social/events"
import { loadPosts, type PostDto } from "./dto"

// PostService (MINGROVE section 6.2): feed, profile and latest lists, detail,
// creation with an optional staged image, deletion and V2 editing.

export interface ListPostsQuery {
    scope: "following" | "profile" | "latest"
    authorId?: number
    media?: "any" | "only"
    cursor?: string
    limit: number
}

async function requireVisibleAccount(viewerId: number, userId: number) {
    if (userId === viewerId) return
    const rows = await db().$queryRaw<{ ok: boolean }[]>`
        SELECT ${pairAllowed(viewerId, "u")} AS ok FROM "User" u WHERE u.id = ${userId}`
    if (!rows[0]?.ok) throw new AppError("NOT_FOUND")
}

export async function listPosts(member: MemberPrincipal, query: ListPostsQuery): Promise<{ items: PostDto[]; nextCursor: string | null }> {
    const viewerId = member.user.id
    if (query.scope === "profile" && !query.authorId) throw new AppError("VALIDATION_ERROR", { fields: { authorId: "Required for the profile scope." } })
    if (query.scope !== "profile" && query.authorId) throw new AppError("VALIDATION_ERROR", { fields: { authorId: "Only for the profile scope." } })
    if (query.scope === "profile") await requireVisibleAccount(viewerId, query.authorId!)
    const media = query.media ?? "any"
    const scope = { kind: `posts:${query.scope}`, filter: `author=${query.authorId ?? ""};media=${media}`, viewer: member.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const conditions: Prisma.Sql[] = [Prisma.sql`p.moderation = 'VISIBLE'`, accountVisible("u"), noBlockBetween(viewerId, "u.id")]
    if (query.scope === "following") {
        conditions.push(Prisma.sql`(p."authorId" = ${viewerId} OR EXISTS (SELECT 1 FROM "Follow" f WHERE f."followerId" = ${viewerId} AND f."followingId" = p."authorId"))`)
        conditions.push(notMuted(viewerId, `p."authorId"`))
    } else if (query.scope === "latest") {
        conditions.push(notMuted(viewerId, `p."authorId"`))
    } else {
        conditions.push(Prisma.sql`p."authorId" = ${query.authorId!}`)
    }
    if (media === "only") conditions.push(Prisma.sql`p."imageAssetId" IS NOT NULL`)
    if (position) conditions.push(Prisma.sql`(p."createdAt", p.id) < (${new Date(String(position[0]))}::timestamptz, ${Number(position[1])}::int)`)
    const rows = await db().$queryRaw<{ id: number; createdAt: Date }[]>`
        SELECT p.id, p."createdAt" FROM "Post" p JOIN "User" u ON u.id = p."authorId"
        WHERE ${Prisma.join(conditions, " AND ")}
        ORDER BY p."createdAt" DESC, p.id DESC
        LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.createdAt.toISOString(), row.id])
    return { items: await loadPosts(db(), viewerId, page.items.map(row => row.id)), nextCursor: page.nextCursor }
}

// postIsVisible(viewer, post), evaluated on current rows.
export async function visiblePostIds(client: Tx | ReturnType<typeof db>, viewerId: number, ids: number[]): Promise<Set<number>> {
    if (!ids.length) return new Set()
    const rows = await client.$queryRaw<{ id: number }[]>`
        SELECT p.id FROM "Post" p JOIN "User" u ON u.id = p."authorId"
        WHERE p.id = ANY(${ids}::int[]) AND p.moderation = 'VISIBLE' AND ${pairAllowed(viewerId, "u")}`
    return new Set(rows.map(row => row.id))
}

export async function getPost(member: MemberPrincipal, postId: number): Promise<PostDto> {
    const visible = await visiblePostIds(db(), member.user.id, [postId])
    if (!visible.has(postId)) throw new AppError("NOT_FOUND")
    const [post] = await loadPosts(db(), member.user.id, [postId])
    if (!post) throw new AppError("NOT_FOUND")
    return post
}

// Locks a staged image of this member for this purpose and marks it attached.
export async function attachStagedAsset(tx: Tx, ownerId: number, assetId: string, purpose: "AVATAR" | "POST", field: string): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ ownerId: number | null; purpose: string; state: string; stagedExpiresAt: Date; variants: number }>>`
        SELECT a."ownerId", a.purpose::text AS purpose, a.state::text AS state, a."stagedExpiresAt",
               (SELECT count(*) FROM "MediaVariant" v WHERE v."assetId" = a.id AND v."confirmedAt" IS NOT NULL)::int AS variants
        FROM "MediaAsset" a WHERE a.id = ${assetId}::uuid FOR UPDATE`
    const asset = rows[0]
    const now = await dbNow(tx)
    if (!asset || asset.ownerId !== ownerId || asset.purpose !== purpose || asset.state !== "STAGED" || asset.stagedExpiresAt <= now || asset.variants < 2) {
        throw new AppError("VALIDATION_ERROR", { fields: { [field]: "Upload the image again." } })
    }
    await tx.$executeRaw`UPDATE "MediaAsset" SET state = 'ATTACHED', "attachedAt" = ${now}, "updatedAt" = ${now} WHERE id = ${assetId}::uuid`
}

export async function queueMediaCleanup(tx: Tx, assetIds: Array<string | null | undefined>) {
    for (const assetId of assetIds) {
        if (!assetId) continue
        await enqueueJob(tx, { kind: "DELETE_MEDIA", assetId }, { dedupeKey: jobKeys.media(assetId), resourceKey: assetId })
    }
}

export interface CreatePostInput {
    content: string
    imageAssetId?: string
    imageAltText?: string
}

export async function createPost(member: MemberPrincipal, input: CreatePostInput, idempotency: IdempotencyContext): Promise<{ status: number; data: PostDto }> {
    const viewerId = member.user.id
    return runIdempotent(idempotency, {
        create: async context => {
            const postId = await withTransaction(async tx => {
                const actor = (await shareMembers(tx, [viewerId])).get(viewerId)
                if (!isEligibleMember(actor)) throw new AppError("ACCOUNT_RESTRICTED")
                if (input.imageAssetId) await attachStagedAsset(tx, viewerId, input.imageAssetId, "POST", "imageAssetId")
                const now = await dbNow(tx)
                const post = await tx.post.create({
                    data: {
                        authorId: viewerId,
                        content: input.content,
                        imageAssetId: input.imageAssetId ?? null,
                        imageAltText: input.imageAssetId ? input.imageAltText! : null,
                        createdAt: now
                    },
                    select: { id: true, resourceKey: true }
                })
                await recordActivity(tx, "POST_CREATED", { actorId: viewerId, subjectKey: post.resourceKey })
                await recordReceipt(tx, context, `post:${post.id}`, 201)
                return post.id
            })
            return { status: 201, data: await getPost(member, postId) }
        },
        replay: async receipt => {
            const id = Number(receipt.resourceRef?.split(":")[1])
            return { status: receipt.httpStatus, data: await getPost(member, id) }
        }
    })
}

export async function deletePost(member: MemberPrincipal, postId: number): Promise<{ deleted: true; id: number }> {
    const viewerId = member.user.id
    await withTransaction(async tx => {
        const actor = (await shareMembers(tx, [viewerId])).get(viewerId)
        if (!isEligibleMember(actor)) throw new AppError("ACCOUNT_RESTRICTED")
        const post = await lockPost(tx, postId)
        if (!post) throw new AppError("NOT_FOUND")
        if (post.authorId !== viewerId) {
            const visible = await visiblePostIds(tx, viewerId, [postId])
            throw new AppError(visible.has(postId) ? "FORBIDDEN" : "NOT_FOUND")
        }
        await tx.post.delete({ where: { id: postId } })
        await queueMediaCleanup(tx, [post.imageAssetId])
        await appendJournal(tx, journalScope.post(post.resourceKey), "CONTENT_STATE", { state: "DELETED", by: "member" })
        await recordActivity(tx, "POST_DELETED", { actorId: viewerId, subjectKey: post.resourceKey })
    })
    return { deleted: true, id: postId }
}

export interface EditPostInput {
    expectedVersion: number
    content: string
    imageAssetId?: string | null
    imageAltText?: string
}

// V2: the author edits text and image with an explicit version check.
export async function editPost(member: MemberPrincipal, postId: number, input: EditPostInput): Promise<PostDto> {
    const viewerId = member.user.id
    await withTransaction(async tx => {
        const actor = (await shareMembers(tx, [viewerId])).get(viewerId)
        if (!isEligibleMember(actor)) throw new AppError("ACCOUNT_RESTRICTED")
        const post = await lockPost(tx, postId)
        if (!post) throw new AppError("NOT_FOUND")
        if (post.authorId !== viewerId) {
            const visible = await visiblePostIds(tx, viewerId, [postId])
            throw new AppError(visible.has(postId) ? "FORBIDDEN" : "NOT_FOUND")
        }
        const current = await tx.post.findUniqueOrThrow({ where: { id: postId }, select: { version: true, imageAltText: true } })
        if (current.version !== input.expectedVersion) throw new AppError("STALE_VERSION")
        let imageAssetId = post.imageAssetId
        let imageAltText = current.imageAltText
        if (input.imageAssetId === null) {
            imageAssetId = null
            imageAltText = null
        } else if (input.imageAssetId && input.imageAssetId !== post.imageAssetId) {
            await attachStagedAsset(tx, viewerId, input.imageAssetId, "POST", "imageAssetId")
            imageAssetId = input.imageAssetId
        }
        if (imageAssetId) {
            imageAltText = input.imageAltText ?? imageAltText
            if (!imageAltText) throw new AppError("VALIDATION_ERROR", { fields: { imageAltText: "Describe the image." } })
        } else if (input.imageAltText) {
            throw new AppError("VALIDATION_ERROR", { fields: { imageAltText: "Only with an image." } })
        }
        const now = await dbNow(tx)
        const version = current.version + 1
        await tx.post.update({ where: { id: postId }, data: { content: input.content, imageAssetId, imageAltText, version, editedAt: now } })
        if (post.imageAssetId && post.imageAssetId !== imageAssetId) await queueMediaCleanup(tx, [post.imageAssetId])
        await appendJournal(tx, journalScope.post(post.resourceKey), "CONTENT_STATE", { state: "EDITED", version, by: "member" })
    })
    return getPost(member, postId)
}
