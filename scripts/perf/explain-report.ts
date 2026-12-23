// Query report for the standard benchmark dataset (PLAN section 10, "Query
// measurement and optimization"). Calls the real service functions as one
// benchmark member, captures every SELECT they send to PostgreSQL, then runs
// EXPLAIN (ANALYZE, BUFFERS) on each with the same parameters.
//
//   DATABASE_URL=<.../mingrove_bench> npx tsx scripts/perf/explain-report.ts > docs/performance/query-report.md
//
// Only for a disposable database whose name contains "bench" (ANALYZE runs
// the statements; the services called here only read).
import pg from "pg"

interface Captured {
    operation: string
    text: string
    values: unknown[]
}

const captured: Captured[] = []
let current = "setup"
let capturing = true
const originalQuery = pg.Client.prototype.query as (...args: unknown[]) => unknown
pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
    const [first, second] = args
    const text = typeof first === "string" ? first : (first as { text?: string })?.text
    const values = (typeof first === "object" && first && "values" in first ? (first as { values?: unknown[] }).values : Array.isArray(second) ? second : []) ?? []
    if (capturing && text && /^\s*(SELECT|WITH)\b/i.test(text)) captured.push({ operation: current, text, values })
    return originalQuery.apply(this, args)
} as typeof pg.Client.prototype.query

async function main() {
    const url = process.env.DATABASE_URL ?? ""
    if (!new URL(url).pathname.includes("bench")) throw new Error("Use a disposable benchmark database (its name must contain \"bench\")")
    const { db, disconnectDb } = await import("../../lib/server/db/prisma")
    const posts = await import("../../lib/server/posts/service")
    const comments = await import("../../lib/server/comments/service")
    const members = await import("../../lib/server/members/service")
    const search = await import("../../lib/server/search/service")
    const stats = await import("../../lib/server/stats/service")
    const analytics = await import("../../lib/server/analytics/service")
    const notifications = await import("../../lib/server/notifications/service")
    type Member = Parameters<typeof posts.listPosts>[0]

    capturing = false
    const user = await db().user.findFirstOrThrow({ where: { username: "bench_500" }, select: { id: true, identityKey: true, username: true, displayName: true, email: true, role: true, lifecycle: true, moderation: true, emailVerifiedAt: true, authVersion: true } })
    const now = new Date()
    const member = { kind: "member", sessionId: "00000000-0000-4000-8000-000000000000", user, authenticatedAt: now, expiresAt: now, absoluteExpiresAt: now, fresh: true, csrfToken: "", now } as unknown as Member
    const somePost = await db().post.findFirstOrThrow({ where: { comments: { some: {} } }, orderBy: { id: "asc" }, select: { id: true, authorId: true } })
    capturing = true

    const operations: Array<[string, () => Promise<unknown>]> = [
        ["Following feed, first page", () => posts.listPosts(member, { scope: "following", limit: 20 })],
        ["Following feed, second page", async () => {
            const first = await posts.listPosts(member, { scope: "following", limit: 20 })
            captured.length = captured.findIndex(item => item.operation === "Following feed, second page")
            return posts.listPosts(member, { scope: "following", limit: 20, cursor: first.nextCursor ?? undefined })
        }],
        ["Latest feed (V2)", () => posts.listPosts(member, { scope: "latest", limit: 20 })],
        ["Profile posts", () => posts.listPosts(member, { scope: "profile", authorId: somePost.authorId, limit: 20 })],
        ["Post detail", () => posts.getPost(member, somePost.id)],
        ["Replies, oldest first", () => comments.listComments(member, somePost.id, { limit: 20 })],
        ["Profile", () => members.getMember(member, somePost.authorId)],
        ["People search", () => members.listMembers(member, { mode: "people", q: "bench_12", limit: 20 })],
        ["Suggestions", () => members.listMembers(member, { mode: "suggested", limit: 3 })],
        ["Post search (V2)", () => search.search(member, { q: "falcon", type: "posts", limit: 20 })],
        ["Notifications (V2)", () => notifications.listNotifications(member, { limit: 30 })],
        ["Community statistics snapshot", () => stats.getCommunityStats()],
        ["Statistics refresh (worker, every 60 s)", () => stats.computeStatistics()],
        ["Personal analytics, 30 days (V2)", () => analytics.ownAnalytics(member, "30", "Asia/Qatar")],
        ["Operational analytics, 30 days (V2)", () => analytics.operationalAnalytics("30", "UTC")]
    ]
    for (const [name, run] of operations) {
        current = name
        await run()
    }
    capturing = false

    const client = new pg.Client({ connectionString: url })
    await client.connect()
    const version = (await originalQuery.call(client, "SHOW server_version") as { rows: Array<{ server_version: string }> }).rows[0].server_version
    const counts = (await originalQuery.call(client, `SELECT (SELECT count(*) FROM "User") AS users, (SELECT count(*) FROM "Post") AS posts, (SELECT count(*) FROM "Comment") AS comments, (SELECT count(*) FROM "Like") AS likes, (SELECT count(*) FROM "Follow") AS follows`) as { rows: Array<Record<string, string>> }).rows[0]
    const lines: string[] = [
        "# Query report: standard benchmark dataset",
        "",
        `Generated by \`scripts/perf/explain-report.ts\` on ${new Date().toISOString().slice(0, 10)}. PostgreSQL ${version}; ${counts.users} members, ${counts.posts} posts, ${counts.comments} replies, ${counts.likes} likes, ${counts.follows} follows (\`npm run db:seed:benchmark\`). Each row is one statement a service sent, explained with its real parameters. Times are server-side execution times on a warm cache.`,
        "",
        "| Operation | # | Execution (ms) | Planning (ms) | Rows | Plan root | Sequential scans of large tables | Buffers hit / read |",
        "| --- | ---: | ---: | ---: | ---: | --- | --- | --- |"
    ]
    const large = new Set(["Post", "Comment", "Like", "Follow", "User", "ActivityEvent", "Notification"])
    const totals = new Map<string, number>()
    let index = 0
    let lastOperation = ""
    for (const query of captured) {
        index = query.operation === lastOperation ? index + 1 : 1
        lastOperation = query.operation
        const result = await originalQuery.call(client, { text: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query.text}`, values: query.values }) as { rows: Array<{ "QUERY PLAN": unknown }> }
        const plan = (result.rows[0]["QUERY PLAN"] as Array<{ Plan: Record<string, unknown>; "Execution Time": number; "Planning Time": number }>)[0]
        const seqScans: string[] = []
        const walk = (node: Record<string, unknown>) => {
            if (node["Node Type"] === "Seq Scan" && large.has(String(node["Relation Name"]))) seqScans.push(String(node["Relation Name"]))
            for (const child of (node.Plans as Array<Record<string, unknown>> | undefined) ?? []) walk(child)
        }
        walk(plan.Plan)
        totals.set(query.operation, (totals.get(query.operation) ?? 0) + plan["Execution Time"])
        lines.push(`| ${query.operation} | ${index} | ${plan["Execution Time"].toFixed(2)} | ${plan["Planning Time"].toFixed(2)} | ${plan.Plan["Actual Rows"]} | ${plan.Plan["Node Type"]} | ${seqScans.length ? [...new Set(seqScans)].join(", ") : "none"} | ${plan.Plan["Shared Hit Blocks"] ?? 0} / ${plan.Plan["Shared Read Blocks"] ?? 0} |`)
    }
    lines.push("", "## Total database time per operation", "", "| Operation | Statements | Execution (ms) |", "| --- | ---: | ---: |")
    for (const [operation, total] of totals) lines.push(`| ${operation} | ${captured.filter(item => item.operation === operation).length} | ${total.toFixed(2)} |`)
    lines.push("")
    process.stdout.write(lines.join("\n"))
    await client.end()
    await disconnectDb()
}

main().catch(error => {
    console.error(error)
    process.exitCode = 1
})
