// The standard benchmark dataset (MINGROVE section 9; D-26): 1,000 members,
// 20,000 posts, 100,000 comments, 200,000 likes and 20,000 follows, generated
// in bulk SQL. Only for a disposable database whose name contains "bench".
//
//   npm run db:seed:benchmark
//
// Also issues one session per k6 virtual user into tests/performance/.sessions.json
// (git-ignored), so the load test measures the application, not sign-in.
import { writeFileSync } from "node:fs"
import { csrfTokenFor } from "../../lib/server/auth/csrf"
import { cookieNames } from "../../lib/server/auth/cookies"
import { hashPassword } from "../../lib/server/auth/password"
import { createSession } from "../../lib/server/auth/sessions"
import { getConfig } from "../../lib/server/config"
import { db, disconnectDb } from "../../lib/server/db/prisma"
import { withTransaction } from "../../lib/server/db/transaction"
import { refreshStatistics } from "../../lib/server/stats/service"

const SIZE = { members: 1000, posts: 20_000, comments: 100_000, likes: 200_000, follows: 20_000, virtualUsers: 25 }

async function main() {
    const config = getConfig()
    if (config.isHosted) throw new Error("Never seed benchmark data in a hosted environment")
    const name = new URL(config.DATABASE_URL).pathname.slice(1)
    if (!name.includes("bench")) throw new Error(`Refusing: database "${name}" is not a disposable benchmark database (its name must contain "bench")`)
    if ((await db().user.count()) > 0) throw new Error("The benchmark database must be empty")
    const hash = await hashPassword("benchmark password not for people")
    const words = ["mangrove", "tide", "coast", "network", "packet", "garden", "desert", "falcon", "coffee", "design", "river", "signal", "harbor", "lantern", "orbit"]
    await db().$executeRaw`SELECT setseed(0.42)`
    await db().$executeRaw`
        INSERT INTO "User" (username, "displayName", email, "passwordHash", bio, lifecycle, moderation, role, "emailVerifiedAt", "createdAt", "updatedAt")
        SELECT 'bench_' || g, 'Bench Member ' || g, 'bench' || g || '@bench.test', ${hash}, 'Synthetic benchmark member ' || g,
               'ACTIVE', 'CLEAR', 'MEMBER', now() - interval '90 days', now() - (g || ' minutes')::interval, now()
        FROM generate_series(1, ${SIZE.members}) g`
    await db().$executeRaw`
        INSERT INTO "Post" ("authorId", content, "createdAt", "updatedAt")
        SELECT (SELECT min(id) FROM "User") + (g % ${SIZE.members}),
               'Post ' || g || ' about ' || (${words}::text[])[1 + g % 15] || ' and ' || (${words}::text[])[1 + (g * 7) % 15],
               now() - (g || ' seconds')::interval * 120, now()
        FROM generate_series(1, ${SIZE.posts}) g`
    await db().$executeRaw`
        INSERT INTO "Comment" ("postId", "authorId", content, "createdAt", "updatedAt")
        SELECT (SELECT min(id) FROM "Post") + (g % ${SIZE.posts}), (SELECT min(id) FROM "User") + ((g::bigint * 13) % ${SIZE.members})::int,
               'Reply ' || g, now() - (g || ' seconds')::interval * 20, now()
        FROM generate_series(1, ${SIZE.comments}) g`
    // Distinct pairs by construction: member u likes posts (k * 97 + u * 13) mod posts, k < likes / members.
    await db().$executeRaw`
        INSERT INTO "Like" ("userId", "postId", "createdAt")
        SELECT (SELECT min(id) FROM "User") + (g % ${SIZE.members}),
               (SELECT min(id) FROM "Post") + (((g / ${SIZE.members}) * 97 + (g % ${SIZE.members}) * 13) % ${SIZE.posts}),
               now() - interval '1 day'
        FROM generate_series(0, ${SIZE.likes - 1}) g`
    // Member f follows the next 20 members (f + 1 ... f + 20, wrapping).
    await db().$executeRaw`
        INSERT INTO "Follow" ("followerId", "followingId", "createdAt")
        SELECT (SELECT min(id) FROM "User") + (g % ${SIZE.members}),
               (SELECT min(id) FROM "User") + (((g % ${SIZE.members}) + 1 + g / ${SIZE.members}) % ${SIZE.members}),
               now() - interval '1 day'
        FROM generate_series(0, ${SIZE.follows - 1}) g`
    await db().$executeRaw`ANALYZE`
    await refreshStatistics()
    const members = await db().user.findMany({ orderBy: { id: "asc" }, take: SIZE.virtualUsers, select: { id: true, role: true, authVersion: true } })
    const sessions = []
    for (const member of members) {
        const session = await withTransaction(tx => createSession(tx, member, { deviceLabel: "k6 benchmark" }))
        sessions.push({ userId: member.id, cookie: `${cookieNames().session}=${session.token}`, csrf: csrfTokenFor("session", session.token) })
    }
    writeFileSync("tests/performance/.sessions.json", JSON.stringify(sessions, null, 2), { mode: 0o600 })
    const counts = await db().$queryRaw<Array<Record<string, number>>>`
        SELECT (SELECT count(*) FROM "User")::int AS members, (SELECT count(*) FROM "Post")::int AS posts, (SELECT count(*) FROM "Comment")::int AS comments,
               (SELECT count(*) FROM "Like")::int AS likes, (SELECT count(*) FROM "Follow")::int AS follows`
    console.log(JSON.stringify(counts[0]))
}

main().catch(error => {
    console.error(String(error?.message ?? error))
    process.exitCode = 1
}).finally(() => disconnectDb())
