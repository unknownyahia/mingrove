import { decodeCursor, pageOf } from "../cursor"
import { db, Prisma } from "../db/prisma"
import { dbNow, lockMembers, withTransaction } from "../db/transaction"
import { AppError } from "../errors"
import type { MemberPrincipal } from "../auth/principal"
import { accountVisible, noBlockBetween, notMuted, pairAllowed } from "../policy"
import { appendJournal, journalScope } from "../privacyJournal"
import { attachStagedAsset, queueMediaCleanup } from "../posts/service"
import { loadProfiles, type MemberProfile, type OwnProfile, publicProfile, summaries } from "./dto"

// MemberService (MINGROVE section 6.2): people search and suggestions,
// profiles, own profile edits and relationship lists.

export interface ListMembersQuery {
    q?: string
    mode?: "people" | "suggested"
    cursor?: string
    limit?: number
}

export async function listMembers(member: MemberPrincipal, query: ListMembersQuery): Promise<{ items: MemberProfile[]; nextCursor: string | null }> {
    const viewerId = member.user.id
    if ((query.mode ?? "people") === "suggested") {
        const limit = Math.min(query.limit ?? 3, 10)
        // Eligible accounts the member does not follow, block or mute, preferring
        // recent posting, then recent registration.
        const rows = await db().$queryRaw<{ id: number }[]>`
            SELECT u.id FROM "User" u
            WHERE u.id <> ${viewerId} AND ${pairAllowed(viewerId, "u")} AND ${notMuted(viewerId, "u.id")}
              AND NOT EXISTS (SELECT 1 FROM "Follow" f WHERE f."followerId" = ${viewerId} AND f."followingId" = u.id)
            ORDER BY (SELECT max(p."createdAt") FROM "Post" p WHERE p."authorId" = u.id AND p.moderation = 'VISIBLE') DESC NULLS LAST,
                     u."createdAt" DESC, u.id DESC
            LIMIT ${limit}`
        const profiles = await loadProfiles(db(), viewerId, rows.map(row => row.id))
        return { items: rows.map(row => publicProfile(profiles.get(row.id)!)), nextCursor: null }
    }
    const limit = Math.min(query.limit ?? 20, 50)
    const q = query.q?.trim().toLowerCase() ?? ""
    const scope = { kind: "people", filter: `q=${q}`, viewer: member.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const conditions: Prisma.Sql[] = [accountVisible("u"), noBlockBetween(viewerId, "u.id")]
    if (q) conditions.push(Prisma.sql`(strpos(lower(u.username), ${q}) > 0 OR strpos(lower(u."displayName"), ${q}) > 0 OR strpos(lower(u.bio), ${q}) > 0)`)
    if (position) conditions.push(Prisma.sql`(u.username, u.id) > (${String(position[0])}, ${Number(position[1])}::int)`)
    const rows = await db().$queryRaw<{ id: number; username: string }[]>`
        SELECT u.id, u.username FROM "User" u WHERE ${Prisma.join(conditions, " AND ")}
        ORDER BY u.username ASC, u.id ASC LIMIT ${limit + 1}`
    const page = pageOf(rows, limit, scope, row => [row.username, row.id])
    const profiles = await loadProfiles(db(), viewerId, page.items.map(row => row.id))
    return { items: page.items.map(row => publicProfile(profiles.get(row.id)!)), nextCursor: page.nextCursor }
}

async function requireProfileAccess(viewerId: number, userId: number) {
    if (userId === viewerId) return
    const rows = await db().$queryRaw<{ ok: boolean }[]>`SELECT ${pairAllowed(viewerId, "u")} AS ok FROM "User" u WHERE u.id = ${userId}`
    if (!rows[0]?.ok) throw new AppError("NOT_FOUND")
}

export async function getMember(member: MemberPrincipal, userId: number): Promise<OwnProfile | MemberProfile> {
    await requireProfileAccess(member.user.id, userId)
    const profile = (await loadProfiles(db(), member.user.id, [userId])).get(userId)
    if (!profile) throw new AppError("NOT_FOUND")
    return userId === member.user.id ? profile : publicProfile(profile)
}

export interface UpdateProfileInput {
    expectedUpdatedAt: Date
    username?: string
    displayName?: string
    bio?: string
    avatarAssetId?: string | null
}

// Concurrency stamps advance monotonically even within one millisecond.
export function nextStamp(previous: Date, now: Date): Date {
    return now.getTime() > previous.getTime() ? now : new Date(previous.getTime() + 1)
}

export async function updateOwnProfile(member: MemberPrincipal, userId: number, input: UpdateProfileInput): Promise<OwnProfile> {
    const viewerId = member.user.id
    if (userId !== viewerId) {
        await requireProfileAccess(viewerId, userId)
        throw new AppError("FORBIDDEN")
    }
    await withTransaction(async tx => {
        const locked = (await lockMembers(tx, [viewerId])).get(viewerId)
        if (!locked) throw new AppError("SESSION_EXPIRED")
        const current = await tx.user.findUniqueOrThrow({
            where: { id: viewerId },
            select: { username: true, displayName: true, bio: true, avatarAssetId: true, updatedAt: true }
        })
        if (current.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new AppError("STALE_VERSION")
        const fields: Array<"username" | "displayName" | "bio" | "avatar"> = []
        const data: Prisma.UserUpdateInput = {}
        if (input.username !== undefined && input.username !== current.username) {
            const taken = await tx.user.findUnique({ where: { username: input.username }, select: { id: true } })
            if (taken) throw new AppError("CONFLICT", { fields: { username: "This handle is taken." } })
            data.username = input.username
            fields.push("username")
        }
        if (input.displayName !== undefined && input.displayName !== current.displayName) {
            data.displayName = input.displayName
            fields.push("displayName")
        }
        if (input.bio !== undefined && input.bio !== current.bio) {
            data.bio = input.bio
            fields.push("bio")
        }
        if (input.avatarAssetId !== undefined && input.avatarAssetId !== current.avatarAssetId) {
            if (input.avatarAssetId) await attachStagedAsset(tx, viewerId, input.avatarAssetId, "AVATAR", "avatarAssetId")
            data.avatar = input.avatarAssetId ? { connect: { id: input.avatarAssetId } } : { disconnect: true }
            fields.push("avatar")
        }
        const now = await dbNow(tx)
        data.updatedAt = nextStamp(current.updatedAt, now)
        await tx.user.update({ where: { id: viewerId }, data })
        // The release trigger marked the previous avatar DELETE_PENDING.
        if (fields.includes("avatar")) await queueMediaCleanup(tx, [current.avatarAssetId])
        if (fields.length) await appendJournal(tx, journalScope.profile(locked.identityKey), "PROFILE_CHANGED", { fields, by: "member" })
    })
    const profile = (await loadProfiles(db(), viewerId, [viewerId])).get(viewerId)!
    return profile
}

async function relationshipList(member: MemberPrincipal, userId: number, direction: "followers" | "following", query: { cursor?: string; limit: number }) {
    const viewerId = member.user.id
    await requireProfileAccess(viewerId, userId)
    const scope = { kind: direction, filter: `user=${userId}`, viewer: member.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 2)
    const anchor = direction === "followers" ? Prisma.raw(`f."followingId"`) : Prisma.raw(`f."followerId"`)
    const other = direction === "followers" ? Prisma.raw(`f."followerId"`) : Prisma.raw(`f."followingId"`)
    const after = position ? Prisma.sql`AND (f."createdAt", f.id) < (${new Date(String(position[0]))}::timestamptz, ${Number(position[1])}::int)` : Prisma.empty
    const rows = await db().$queryRaw<Array<{ followId: number; createdAt: Date; id: number; username: string; displayName: string; avatarAssetId: string | null }>>`
        SELECT f.id AS "followId", f."createdAt", u.id, u.username, u."displayName", u."avatarAssetId"::text AS "avatarAssetId"
        FROM "Follow" f JOIN "User" u ON u.id = ${other}
        WHERE ${anchor} = ${userId} AND ${accountVisible("u")} AND ${noBlockBetween(viewerId, "u.id")} ${after}
        ORDER BY f."createdAt" DESC, f.id DESC LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.createdAt.toISOString(), row.followId])
    return { items: await summaries(db(), page.items), nextCursor: page.nextCursor }
}

export const listFollowers = (member: MemberPrincipal, userId: number, query: { cursor?: string; limit: number }) => relationshipList(member, userId, "followers", query)
export const listFollowing = (member: MemberPrincipal, userId: number, query: { cursor?: string; limit: number }) => relationshipList(member, userId, "following", query)
