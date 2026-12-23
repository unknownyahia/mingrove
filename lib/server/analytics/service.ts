import type { MemberPrincipal } from "../auth/principal"
import { getConfig } from "../config"
import { db, Prisma } from "../db/prisma"
import { AppError } from "../errors"
import { accountVisible, noBlockBetween } from "../policy"

// V2 trends (MINGROVE section 6.9; D-31): ActivityEvent counts by UTC day,
// labelled for display in the viewer's time zone.

export type Range = "7" | "30" | "90"

export interface TrendDto {
    range: Range
    timezone: string
    coverageStart: string
    demoDataset: boolean
    definitions: Record<string, string>
    buckets: Array<{ start: string; values: Record<string, number> }>
    comparison: Record<string, number> | null
}

const DAY = 86_400_000

export function validTimezone(timezone: string) {
    try {
        new Intl.DateTimeFormat("en", { timeZone: timezone })
        return true
    } catch {
        return false
    }
}

function window(range: Range) {
    const days = Number(range)
    const now = new Date()
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    const start = new Date(today - (days - 1) * DAY)
    const end = new Date(today + DAY)
    return { days, start, end, previousStart: new Date(start.getTime() - days * DAY) }
}

interface MetricSpec {
    key: string
    definition: string
    sql: Prisma.Sql
}

async function trend(metrics: MetricSpec[], range: Range, timezone: string, coverageCondition: Prisma.Sql): Promise<TrendDto> {
    if (!validTimezone(timezone)) throw new AppError("VALIDATION_ERROR", { fields: { timezone: "Use an IANA time zone, for example Asia/Qatar." } })
    const { days, start, end, previousStart } = window(range)
    const buckets = Array.from({ length: days }, (_, index) => ({ start: new Date(start.getTime() + index * DAY).toISOString(), values: Object.fromEntries(metrics.map(metric => [metric.key, 0])) as Record<string, number> }))
    const totalsPrevious: Record<string, number> = Object.fromEntries(metrics.map(metric => [metric.key, 0]))
    for (const metric of metrics) {
        const rows = await db().$queryRaw<Array<{ day: Date; value: number }>>`
            SELECT date_trunc('day', e."occurredAt" AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS day, ${metric.sql} AS value
            FROM "ActivityEvent" e LEFT JOIN "User" a ON a.id = e."actorId"
            WHERE e."occurredAt" >= ${previousStart} AND e."occurredAt" < ${end}
            GROUP BY 1`
        for (const row of rows) {
            const time = new Date(row.day).getTime()
            if (time >= start.getTime()) {
                const bucket = buckets[Math.round((time - start.getTime()) / DAY)]
                if (bucket) bucket.values[metric.key] = Number(row.value)
            } else {
                totalsPrevious[metric.key] += Number(row.value)
            }
        }
    }
    const coverage = await db().$queryRaw<{ first: Date | null }[]>`SELECT min(e."occurredAt") AS first FROM "ActivityEvent" e WHERE ${coverageCondition}`
    const coverageStart = coverage[0]?.first ?? start
    const label = getConfig().DEMO_DATASET_LABEL
    return {
        range,
        timezone,
        coverageStart: coverageStart.toISOString(),
        demoDataset: Boolean(label),
        definitions: Object.fromEntries(metrics.map(metric => [metric.key, metric.definition])),
        buckets,
        // Compare with the equivalent previous period only when it is fully covered.
        comparison: coverageStart.getTime() <= previousStart.getTime() ? totalsPrevious : null
    }
}

function countWhere(condition: Prisma.Sql): Prisma.Sql {
    return Prisma.sql`(count(*) FILTER (WHERE ${condition}))::int`
}

// Definitions are shown to readers next to each chart, so they are plain
// language: no event names or decision IDs (P-037). The SQL says which events count.
export async function ownAnalytics(member: MemberPrincipal, range: Range, timezone: string) {
    const me = member.user.id
    // Received events count only from actors the member can currently see.
    const fromVisible = Prisma.sql`e."recipientId" = ${me} AND e."actorId" IS NOT NULL AND ${accountVisible("a")} AND ${noBlockBetween(me, "a.id")}`
    return trend([
        { key: "postsPublished", definition: "Posts you published.", sql: countWhere(Prisma.sql`e.kind = 'POST_CREATED' AND e."actorId" = ${me}`) },
        { key: "commentsWritten", definition: "Replies you wrote.", sql: countWhere(Prisma.sql`e.kind = 'COMMENT_CREATED' AND e."actorId" = ${me}`) },
        { key: "likesReceived", definition: "Likes on your posts from members you can see.", sql: countWhere(Prisma.sql`e.kind = 'LIKE_ADDED' AND ${fromVisible}`) },
        { key: "commentsReceived", definition: "Replies to your posts from members you can see.", sql: countWhere(Prisma.sql`e.kind = 'COMMENT_CREATED' AND ${fromVisible}`) },
        { key: "followersGained", definition: "New follows from members you can see.", sql: countWhere(Prisma.sql`e.kind = 'FOLLOW_ADDED' AND ${fromVisible}`) },
        { key: "followersLost", definition: "Unfollows, including follows removed by blocks.", sql: countWhere(Prisma.sql`e.kind = 'FOLLOW_REMOVED' AND e."recipientId" = ${me}`) }
    ], range, timezone, Prisma.sql`e."actorId" = ${me} OR e."recipientId" = ${me}`)
}

export async function operationalAnalytics(range: Range, timezone: string) {
    const eligibleActor = accountVisible("a")
    return trend([
        { key: "newVerifiedMembers", definition: "Accounts that verified their email.", sql: countWhere(Prisma.sql`e.kind = 'ACCOUNT_VERIFIED'`) },
        // Active members: distinct visible actors of the four events below (D-31).
        { key: "activeMembers", definition: "Members who posted, replied, liked or followed that day, each counted once; only active, unsuspended accounts count.",
            sql: Prisma.sql`(count(DISTINCT e."actorId") FILTER (WHERE e.kind IN ('POST_CREATED', 'COMMENT_CREATED', 'LIKE_ADDED', 'FOLLOW_ADDED') AND ${eligibleActor}))::int` },
        { key: "posts", definition: "Posts created.", sql: countWhere(Prisma.sql`e.kind = 'POST_CREATED'`) },
        { key: "postsDeleted", definition: "Posts deleted by their authors.", sql: countWhere(Prisma.sql`e.kind = 'POST_DELETED'`) },
        { key: "comments", definition: "Replies created.", sql: countWhere(Prisma.sql`e.kind = 'COMMENT_CREATED'`) },
        { key: "likes", definition: "Likes added.", sql: countWhere(Prisma.sql`e.kind = 'LIKE_ADDED'`) },
        { key: "likesRemoved", definition: "Likes removed.", sql: countWhere(Prisma.sql`e.kind = 'LIKE_REMOVED'`) },
        { key: "follows", definition: "Follows added.", sql: countWhere(Prisma.sql`e.kind = 'FOLLOW_ADDED'`) },
        { key: "followsRemoved", definition: "Follows removed, including by blocks.", sql: countWhere(Prisma.sql`e.kind = 'FOLLOW_REMOVED'`) },
        { key: "accountsDeleted", definition: "Accounts purged after deletion.", sql: countWhere(Prisma.sql`e.kind = 'ACCOUNT_DELETED'`) }
    ], range, timezone, Prisma.sql`TRUE`)
}
