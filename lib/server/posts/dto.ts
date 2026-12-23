import type { db } from "../db/prisma"
import type { Tx } from "../db/transaction"
import { imageRefs, type ImageRef, type MemberSummary, toSummary } from "../members/dto"
import { accountVisible, noBlockBetween } from "../policy"

// PostDto and CommentDto projections (MINGROVE section 5). Counts are
// viewer-dependent: they exclude interactions by accounts the viewer cannot see.

type Client = Tx | ReturnType<typeof db>

export interface PostDto {
    id: number
    author: MemberSummary
    content: string
    image: (ImageRef & { altText: string }) | null
    createdAt: string
    editedAt: string | null
    version: number
    counts: { likes: number; comments: number }
    viewer: { liked: boolean; saved: boolean }
    capabilities: { canDelete: boolean; canEdit: boolean; canReply: boolean; canReport: boolean }
}

export interface CommentDto {
    id: number
    postId: number
    author: MemberSummary
    content: string
    createdAt: string
    capabilities: { canDelete: boolean; canReport: boolean }
}

interface PostRow {
    id: number
    authorId: number
    content: string
    imageAssetId: string | null
    imageAltText: string | null
    version: number
    editedAt: Date | null
    createdAt: Date
    likes: number
    comments: number
    liked: boolean
    saved: boolean
    username: string
    displayName: string
    avatarAssetId: string | null
}

// Loads posts by ID in the given order. Rows that no longer exist are skipped;
// callers apply visibility before choosing the IDs.
export async function loadPosts(client: Client, viewerId: number, ids: number[]): Promise<PostDto[]> {
    if (!ids.length) return []
    const rows = await client.$queryRaw<PostRow[]>`
        SELECT p.id, p."authorId", p.content, p."imageAssetId"::text AS "imageAssetId", p."imageAltText", p.version, p."editedAt", p."createdAt",
          (SELECT count(*) FROM "Like" l JOIN "User" lu ON lu.id = l."userId"
             WHERE l."postId" = p.id AND ${accountVisible("lu")} AND ${noBlockBetween(viewerId, "lu.id")})::int AS likes,
          (SELECT count(*) FROM "Comment" c JOIN "User" cu ON cu.id = c."authorId"
             WHERE c."postId" = p.id AND c.moderation = 'VISIBLE' AND ${accountVisible("cu")} AND ${noBlockBetween(viewerId, "cu.id")})::int AS comments,
          EXISTS (SELECT 1 FROM "Like" l WHERE l."postId" = p.id AND l."userId" = ${viewerId}) AS liked,
          EXISTS (SELECT 1 FROM "Bookmark" b WHERE b."postId" = p.id AND b."userId" = ${viewerId}) AS saved,
          u.username, u."displayName", u."avatarAssetId"::text AS "avatarAssetId"
        FROM "Post" p JOIN "User" u ON u.id = p."authorId"
        WHERE p.id = ANY(${ids}::int[])`
    const images = await imageRefs(client, rows.flatMap(row => [row.avatarAssetId, row.imageAssetId]))
    const byId = new Map(rows.map(row => [row.id, row]))
    const out: PostDto[] = []
    for (const id of ids) {
        const row = byId.get(id)
        if (!row) continue
        const own = row.authorId === viewerId
        const image = row.imageAssetId ? images.get(row.imageAssetId) : undefined
        out.push({
            id: row.id,
            author: toSummary({ id: row.authorId, username: row.username, displayName: row.displayName, avatarAssetId: row.avatarAssetId }, images),
            content: row.content,
            image: image ? { ...image, altText: row.imageAltText ?? "" } : null,
            createdAt: row.createdAt.toISOString(),
            editedAt: row.editedAt ? row.editedAt.toISOString() : null,
            version: row.version,
            counts: { likes: row.likes, comments: row.comments },
            viewer: { liked: row.liked, saved: row.saved },
            capabilities: { canDelete: own, canEdit: own, canReply: true, canReport: !own }
        })
    }
    return out
}

interface CommentRow {
    id: number
    postId: number
    authorId: number
    postAuthorId: number
    content: string
    createdAt: Date
    username: string
    displayName: string
    avatarAssetId: string | null
}

export async function loadComments(client: Client, viewerId: number, ids: number[]): Promise<CommentDto[]> {
    if (!ids.length) return []
    const rows = await client.$queryRaw<CommentRow[]>`
        SELECT c.id, c."postId", c."authorId", p."authorId" AS "postAuthorId", c.content, c."createdAt",
               u.username, u."displayName", u."avatarAssetId"::text AS "avatarAssetId"
        FROM "Comment" c JOIN "Post" p ON p.id = c."postId" JOIN "User" u ON u.id = c."authorId"
        WHERE c.id = ANY(${ids}::int[])`
    const images = await imageRefs(client, rows.map(row => row.avatarAssetId))
    const byId = new Map(rows.map(row => [row.id, row]))
    return ids.flatMap(id => {
        const row = byId.get(id)
        if (!row) return []
        return [{
            id: row.id,
            postId: row.postId,
            author: toSummary({ id: row.authorId, username: row.username, displayName: row.displayName, avatarAssetId: row.avatarAssetId }, images),
            content: row.content,
            createdAt: row.createdAt.toISOString(),
            capabilities: {
                canDelete: row.authorId === viewerId || row.postAuthorId === viewerId,
                canReport: row.authorId !== viewerId
            }
        }]
    })
}
