import type { MemberPrincipal } from "../auth/principal"
import { decodeCursor, pageOf } from "../cursor"
import { db, Prisma } from "../db/prisma"
import { listMembers } from "../members/service"
import { accountVisible, noBlockBetween, notMuted } from "../policy"
import { loadPosts } from "../posts/dto"

// V2 search (MINGROVE section 6.2): people as in discovery; posts by full-text
// match on the GIN expression index, ranked deterministically.

const RANK_SCALE = 1_000_000

export async function search(member: MemberPrincipal, query: { q: string; type: "people" | "posts"; cursor?: string; limit: number }) {
    if (query.type === "people") {
        return listMembers(member, { q: query.q, mode: "people", cursor: query.cursor, limit: query.limit })
    }
    const viewerId = member.user.id
    const q = query.q.trim()
    const scope = { kind: "search-posts", filter: `q=${q.toLowerCase()}`, viewer: member.user.identityKey }
    const position = decodeCursor(query.cursor, scope, 3)
    const after = position
        ? Prisma.sql`AND (r.rank, r."createdAt", r.id) < (${Number(position[0])}::int, ${new Date(String(position[1]))}::timestamptz, ${Number(position[2])}::int)`
        : Prisma.empty
    const rows = await db().$queryRaw<Array<{ id: number; rank: number; createdAt: Date }>>`
        WITH matched AS (
            SELECT p.id, p."createdAt",
                   round(ts_rank(to_tsvector('simple'::regconfig, p.content), plainto_tsquery('simple'::regconfig, ${q})) * ${RANK_SCALE})::int AS rank
            FROM "Post" p JOIN "User" u ON u.id = p."authorId"
            WHERE p.moderation = 'VISIBLE'
              AND to_tsvector('simple'::regconfig, p.content) @@ plainto_tsquery('simple'::regconfig, ${q})
              AND ${accountVisible("u")} AND ${noBlockBetween(viewerId, "u.id")} AND ${notMuted(viewerId, `p."authorId"`)}
        )
        SELECT r.id, r.rank, r."createdAt" FROM matched r WHERE TRUE ${after}
        ORDER BY r.rank DESC, r."createdAt" DESC, r.id DESC LIMIT ${query.limit + 1}`
    const page = pageOf(rows, query.limit, scope, row => [row.rank, row.createdAt.toISOString(), row.id])
    return { items: await loadPosts(db(), viewerId, page.items.map(row => row.id)), nextCursor: page.nextCursor }
}
