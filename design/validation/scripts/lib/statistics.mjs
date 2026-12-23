// Reference implementation of the community statistics (MINGROVE section 6.9;
// DECISIONS D-12). The eight original metrics keep their formulas, tokenizer,
// stop words and tie-break (lib/repositories/statsRepository.js in the
// original app). They are computed over eligible members (ACTIVE, CLEAR,
// verified email) and visible content, with no minimum word frequency, and are
// the same for every viewer. The worker stores the result in
// StatisticsSnapshot; GET /api/stats reads that row.

export const STOP_WORDS = ["a", "an", "and", "are", "as", "at", "be", "for", "from", "in", "is", "it",
    "of", "on", "or", "our", "that", "the", "this", "to", "with", "we", "you"]

// One statement. Tokenizer: lower-case, replace every character outside
// [a-z0-9] and whitespace with a space, split on whitespace, keep tokens longer
// than two characters that are not stop words. Ties go to the alphabetically
// first word. Requires a UTF-8 database whose ctype lower-cases like
// JavaScript's toLowerCase for the characters that map to ASCII (C.UTF-8 or
// en_US.UTF-8).
export const STATISTICS_SQL = `WITH eligible AS (
  SELECT u.id FROM "User" u
   WHERE u.lifecycle = 'ACTIVE' AND u.moderation = 'CLEAR' AND u."emailVerifiedAt" IS NOT NULL),
visible_posts AS (
  SELECT p.id, p.content FROM "Post" p JOIN eligible e ON e.id = p."authorId"
   WHERE p.moderation = 'VISIBLE'),
tokens AS (
  SELECT regexp_split_to_table(regexp_replace(lower(content), '[^a-z0-9\\s]', ' ', 'g'), '\\s+') AS word
    FROM visible_posts),
top_word AS (
  SELECT word, count(*) AS uses FROM tokens
   WHERE length(word) > 2 AND word <> ALL($1::text[])
   GROUP BY word ORDER BY count(*) DESC, word COLLATE "C" ASC LIMIT 1)
SELECT (SELECT count(*) FROM eligible)::int AS members,
       (SELECT count(*) FROM visible_posts)::int AS posts,
       (SELECT count(*) FROM "Comment" c JOIN visible_posts v ON v.id = c."postId" JOIN eligible e ON e.id = c."authorId"
         WHERE c.moderation = 'VISIBLE')::int AS comments,
       (SELECT count(*) FROM "Like" l JOIN visible_posts v ON v.id = l."postId" JOIN eligible e ON e.id = l."userId")::int AS likes,
       (SELECT count(*) FROM "Follow" f JOIN eligible a ON a.id = f."followerId" JOIN eligible b ON b.id = f."followingId")::int AS follows,
       (SELECT word FROM top_word) AS "topWord",
       coalesce((SELECT uses FROM top_word), 0)::int AS "topWordCount"`

export async function refreshStatistics(client) {
    const { rows } = await client.query(STATISTICS_SQL, [STOP_WORDS])
    const row = rows[0]
    await client.query(
        `INSERT INTO "StatisticsSnapshot" (id, members, posts, comments, likes, follows, "topWord", "topWordCount", "computedAt")
         VALUES (1, $1, $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (id) DO UPDATE SET members = EXCLUDED.members, posts = EXCLUDED.posts, comments = EXCLUDED.comments,
           likes = EXCLUDED.likes, follows = EXCLUDED.follows, "topWord" = EXCLUDED."topWord",
           "topWordCount" = EXCLUDED."topWordCount", "computedAt" = EXCLUDED."computedAt"`,
        [row.members, row.posts, row.comments, row.likes, row.follows, row.topWord, row.topWordCount]
    )
    return row
}

// The response shape of GET /api/stats: the original eight fields plus computedAt.
export function toStatisticsDto(snapshot) {
    const members = snapshot.members
    return {
        totalUsers: members,
        totalPosts: snapshot.posts,
        totalComments: snapshot.comments,
        totalLikes: snapshot.likes,
        totalFollows: snapshot.follows,
        averageFollowersPerUser: members > 0 ? snapshot.follows / members : 0,
        averagePostsPerUser: members > 0 ? snapshot.posts / members : 0,
        mostFrequentWord: { word: snapshot.topWord ?? "", count: snapshot.topWordCount },
        computedAt: new Date(snapshot.computedAt).toISOString()
    }
}

// The original JavaScript word metric, kept verbatim for equivalence tests.
export function originalMostFrequentWord(contents) {
    const stop = new Set(STOP_WORDS)
    const counts = new Map()
    contents.forEach(content => {
        String(content || "")
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, " ")
            .split(/\s+/)
            .filter(word => word.length > 2 && !stop.has(word))
            .forEach(word => { counts.set(word, (counts.get(word) || 0) + 1) })
    })
    const [word = "", count = 0] =
        [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || []
    return { word, count }
}
