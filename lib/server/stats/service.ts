import { getConfig } from "../config"
import { db } from "../db/prisma"

// Community statistics (MINGROVE section 6.9; D-12): the eight original
// metrics over eligible members and visible content, computed by one SQL
// statement, stored in the single-row snapshot by the worker and read here.

export const STOP_WORDS = ["a", "an", "and", "are", "as", "at", "be", "for", "from", "in", "is", "it",
    "of", "on", "or", "our", "that", "the", "this", "to", "with", "we", "you"]

const NON_WORD = "[^a-z0-9\\s]"
const SPACES = "\\s+"

interface StatisticsRow {
    members: number
    posts: number
    comments: number
    likes: number
    follows: number
    topWord: string | null
    topWordCount: number
}

export async function computeStatistics(): Promise<StatisticsRow> {
    const rows = await db().$queryRaw<StatisticsRow[]>`
        WITH eligible AS (
          SELECT u.id FROM "User" u
           WHERE u.lifecycle = 'ACTIVE' AND u.moderation = 'CLEAR' AND u."emailVerifiedAt" IS NOT NULL),
        visible_posts AS (
          SELECT p.id, p.content FROM "Post" p JOIN eligible e ON e.id = p."authorId"
           WHERE p.moderation = 'VISIBLE'),
        tokens AS (
          SELECT regexp_split_to_table(regexp_replace(lower(content), ${NON_WORD}, ' ', 'g'), ${SPACES}) AS word
            FROM visible_posts),
        top_word AS (
          SELECT word, count(*) AS uses FROM tokens
           WHERE length(word) > 2 AND word <> ALL(${STOP_WORDS}::text[])
           GROUP BY word ORDER BY count(*) DESC, word COLLATE "C" ASC LIMIT 1)
        SELECT (SELECT count(*) FROM eligible)::int AS members,
               (SELECT count(*) FROM visible_posts)::int AS posts,
               (SELECT count(*) FROM "Comment" c JOIN visible_posts v ON v.id = c."postId" JOIN eligible e ON e.id = c."authorId"
                 WHERE c.moderation = 'VISIBLE')::int AS comments,
               (SELECT count(*) FROM "Like" l JOIN visible_posts v ON v.id = l."postId" JOIN eligible e ON e.id = l."userId")::int AS likes,
               (SELECT count(*) FROM "Follow" f JOIN eligible a ON a.id = f."followerId" JOIN eligible b ON b.id = f."followingId")::int AS follows,
               (SELECT word FROM top_word) AS "topWord",
               coalesce((SELECT uses FROM top_word), 0)::int AS "topWordCount"`
    return rows[0]
}

export async function refreshStatistics(): Promise<void> {
    const row = await computeStatistics()
    await db().$executeRaw`
        INSERT INTO "StatisticsSnapshot" (id, members, posts, comments, likes, follows, "topWord", "topWordCount", "computedAt")
        VALUES (1, ${row.members}, ${row.posts}, ${row.comments}, ${row.likes}, ${row.follows}, ${row.topWord}, ${row.topWordCount}, now())
        ON CONFLICT (id) DO UPDATE SET members = EXCLUDED.members, posts = EXCLUDED.posts, comments = EXCLUDED.comments,
          likes = EXCLUDED.likes, follows = EXCLUDED.follows, "topWord" = EXCLUDED."topWord",
          "topWordCount" = EXCLUDED."topWordCount", "computedAt" = EXCLUDED."computedAt"`
}

export interface CommunityStatsDto {
    totalUsers: number
    totalPosts: number
    totalComments: number
    totalLikes: number
    totalFollows: number
    averagePostsPerUser: number
    averageFollowersPerUser: number
    mostFrequentWord: { word: string | null; count: number }
    computedAt: string
}

export async function getCommunityStats(): Promise<CommunityStatsDto> {
    let snapshot = getConfig().STATS_REFRESH_SECONDS === 0 ? null : await db().statisticsSnapshot.findUnique({ where: { id: 1 } })
    if (!snapshot) {
        await refreshStatistics()
        snapshot = await db().statisticsSnapshot.findUniqueOrThrow({ where: { id: 1 } })
    }
    const members = snapshot.members
    return {
        totalUsers: members,
        totalPosts: snapshot.posts,
        totalComments: snapshot.comments,
        totalLikes: snapshot.likes,
        totalFollows: snapshot.follows,
        averagePostsPerUser: members > 0 ? snapshot.posts / members : 0,
        averageFollowersPerUser: members > 0 ? snapshot.follows / members : 0,
        mostFrequentWord: { word: snapshot.topWord, count: snapshot.topWordCount },
        computedAt: snapshot.computedAt.toISOString()
    }
}

// The original JavaScript word metric, kept for equivalence tests.
export function originalMostFrequentWord(contents: string[]) {
    const stop = new Set(STOP_WORDS)
    const counts = new Map<string, number>()
    for (const content of contents) {
        String(content || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
            .filter(word => word.length > 2 && !stop.has(word))
            .forEach(word => counts.set(word, (counts.get(word) || 0) + 1))
    }
    const [word = null, count = 0] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || []
    return { word, count }
}
