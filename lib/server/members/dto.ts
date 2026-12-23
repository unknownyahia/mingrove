import { type db, Prisma } from "../db/prisma"
import type { Tx } from "../db/transaction"
import { noBlockBetween, accountVisible } from "../policy"

// Explicit DTO projections (MINGROVE section 5, "DTOs"). Each shape has its
// own allowlist; no member DTO carries email, hashes, keys or internal state.

type Client = Tx | ReturnType<typeof db>

export interface ImageRef {
    id: string
    smallUrl: string
    largeUrl: string
    width: number
    height: number
}

export interface MemberSummary {
    id: number
    username: string
    displayName: string
    avatar: ImageRef | null
}

export interface MemberProfile extends MemberSummary {
    bio: string
    createdAt: string
    counts: { posts: number; followers: number; following: number }
    relationship: { isSelf: boolean; isFollowing: boolean; isMuted: boolean; canInteract: boolean }
}

export interface OwnProfile extends MemberProfile {
    updatedAt: string
}

export function mediaUrl(assetId: string, variant: "small" | "large") {
    return `/api/media/${assetId}?variant=${variant}`
}

// Image references for assets with both variants confirmed. The large
// variant's dimensions give the intrinsic size.
export async function imageRefs(client: Client, assetIds: Array<string | null | undefined>, options: { includeStaged?: boolean } = {}): Promise<Map<string, ImageRef>> {
    const ids = [...new Set(assetIds.filter((id): id is string => Boolean(id)))]
    const out = new Map<string, ImageRef>()
    if (!ids.length) return out
    const states = options.includeStaged ? ["ATTACHED", "STAGED"] : ["ATTACHED"]
    const rows = await client.$queryRaw<Array<{ id: string; width: number; height: number; variants: number }>>`
        SELECT a.id::text AS id, max(v.width) FILTER (WHERE v.kind = 'LARGE') AS width,
               max(v.height) FILTER (WHERE v.kind = 'LARGE') AS height, count(v.id)::int AS variants
        FROM "MediaAsset" a JOIN "MediaVariant" v ON v."assetId" = a.id AND v."confirmedAt" IS NOT NULL
        WHERE a.id = ANY(${ids}::uuid[]) AND a.state::text = ANY(${states}::text[])
        GROUP BY a.id`
    for (const row of rows) {
        if (row.variants < 2 || !row.width || !row.height) continue
        out.set(row.id, { id: row.id, smallUrl: mediaUrl(row.id, "small"), largeUrl: mediaUrl(row.id, "large"), width: row.width, height: row.height })
    }
    return out
}

export interface SummaryRow {
    id: number
    username: string
    displayName: string
    avatarAssetId: string | null
}

export function toSummary(row: SummaryRow, images: Map<string, ImageRef>): MemberSummary {
    return {
        id: row.id,
        username: row.username,
        displayName: row.displayName,
        avatar: row.avatarAssetId ? images.get(row.avatarAssetId) ?? null : null
    }
}

export async function summaries(client: Client, rows: SummaryRow[]): Promise<MemberSummary[]> {
    const images = await imageRefs(client, rows.map(row => row.avatarAssetId))
    return rows.map(row => toSummary(row, images))
}

interface ProfileRow extends SummaryRow {
    bio: string
    createdAt: Date
    updatedAt: Date
    posts: number
    followers: number
    following: number
    isFollowing: boolean
    isMuted: boolean
    canInteract: boolean
}

// Profiles as seen by `viewerId`. Counts include only eligible members and
// visible content, excluding anyone blocked in either direction with the viewer.
export async function loadProfiles(client: Client, viewerId: number, userIds: number[]): Promise<Map<number, OwnProfile>> {
    const ids = [...new Set(userIds)]
    const out = new Map<number, OwnProfile>()
    if (!ids.length) return out
    const rows = await client.$queryRaw<ProfileRow[]>`
        SELECT u.id, u.username, u."displayName", u."avatarAssetId"::text AS "avatarAssetId", u.bio, u."createdAt", u."updatedAt",
          (SELECT count(*) FROM "Post" p WHERE p."authorId" = u.id AND p.moderation = 'VISIBLE')::int AS posts,
          (SELECT count(*) FROM "Follow" f JOIN "User" x ON x.id = f."followerId"
             WHERE f."followingId" = u.id AND ${accountVisible("x")} AND ${noBlockBetween(viewerId, "x.id")})::int AS followers,
          (SELECT count(*) FROM "Follow" f JOIN "User" x ON x.id = f."followingId"
             WHERE f."followerId" = u.id AND ${accountVisible("x")} AND ${noBlockBetween(viewerId, "x.id")})::int AS following,
          EXISTS (SELECT 1 FROM "Follow" f WHERE f."followerId" = ${viewerId} AND f."followingId" = u.id) AS "isFollowing",
          EXISTS (SELECT 1 FROM "Mute" m WHERE m."muterId" = ${viewerId} AND m."mutedId" = u.id) AS "isMuted",
          (u.id <> ${viewerId} AND ${accountVisible("u")} AND ${noBlockBetween(viewerId, "u.id")}) AS "canInteract"
        FROM "User" u WHERE u.id = ANY(${ids}::int[])`
    const images = await imageRefs(client, rows.map(row => row.avatarAssetId))
    for (const row of rows) {
        out.set(row.id, {
            ...toSummary(row, images),
            bio: row.bio,
            createdAt: row.createdAt.toISOString(),
            counts: { posts: row.posts, followers: row.followers, following: row.following },
            relationship: { isSelf: row.id === viewerId, isFollowing: row.isFollowing, isMuted: row.isMuted, canInteract: row.canInteract },
            updatedAt: row.updatedAt.toISOString()
        })
    }
    return out
}

export function publicProfile(profile: OwnProfile): MemberProfile {
    const { updatedAt: _updatedAt, ...rest } = profile
    return rest
}

export const MEMBER_SUMMARY_SELECT = Prisma.sql`u.id, u.username, u."displayName", u."avatarAssetId"::text AS "avatarAssetId"`
