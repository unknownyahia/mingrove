import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { useRouter } from "next/router"
import { api } from "@/lib/client/api"
import { useTimeZone } from "@/lib/client/external"
import type { TrendDto } from "@/lib/client/types"
import { ErrorNotice, Notice, Spinner } from "./ui"

// Activity trends (D-31): totals with the previous-period comparison, one
// small bar chart per metric (SVG attributes only, no inline styles under the
// CSP) and the same numbers as a table.

const LABELS: Record<string, string> = {
    postsPublished: "Posts published",
    commentsWritten: "Replies written",
    likesReceived: "Likes received",
    commentsReceived: "Replies received",
    followersGained: "Followers gained",
    followersLost: "Followers lost",
    newVerifiedMembers: "New members",
    activeMembers: "Active members",
    posts: "Posts",
    postsDeleted: "Posts deleted",
    comments: "Replies",
    likes: "Likes",
    likesRemoved: "Likes removed",
    follows: "Follows",
    followsRemoved: "Follows removed",
    accountsDeleted: "Accounts deleted"
}

const label = (key: string) => LABELS[key] ?? key.replace(/([A-Z])/g, " $1").replace(/^./, c => c.toUpperCase())
const number = new Intl.NumberFormat()

function BarChart({ values, title }: { values: number[]; title: string }) {
    const width = 280
    const height = 64
    const max = Math.max(1, ...values)
    const step = width / Math.max(values.length, 1)
    const barWidth = Math.max(1, step - (values.length > 40 ? 0.5 : 2))
    return (
        <svg className="chart" viewBox={`0 0 ${width} ${height + 2}`} role="img" aria-label={title} preserveAspectRatio="none">
            <line className="axis" x1={0} y1={height + 1} x2={width} y2={height + 1} strokeWidth={1} />
            {values.map((value, index) => {
                const barHeight = (value / max) * height
                return <rect key={index} className="bar" x={index * step} y={height - barHeight} width={barWidth} height={barHeight} rx={1} />
            })}
        </svg>
    )
}

function change(current: number, previous: number | undefined) {
    if (previous === undefined) return null
    const delta = current - previous
    if (delta === 0) return "Same as the previous period"
    return `${delta > 0 ? "+" : "−"}${number.format(Math.abs(delta))} vs the previous period`
}

export function Trends({ endpoint, basePath }: { endpoint: string; basePath: string }) {
    const router = useRouter()
    const range = router.query.range === "30" || router.query.range === "90" ? router.query.range : "7"
    const timezone = useTimeZone()
    const trends = useQuery({
        queryKey: ["analytics", endpoint, range, timezone],
        queryFn: ({ signal }) => api.get<TrendDto>(`${endpoint}?range=${range}&timezone=${encodeURIComponent(timezone)}`, signal)
    })
    const data = trends.data
    const keys = data ? Object.keys(data.definitions) : []
    const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: data?.timezone ?? "UTC" })
    return (
        <div className="stack">
            <nav className="tabs" aria-label="Range">
                {(["7", "30", "90"] as const).map(option => (
                    <Link key={option} className="tab" href={`${basePath}?range=${option}`} aria-current={range === option ? "page" : undefined}>Last {option} days</Link>
                ))}
            </nav>
            {trends.isPending && <Spinner />}
            <ErrorNotice error={trends.error} onRetry={() => void trends.refetch()} />
            {data && (
                <>
                    <p className="small secondary">Days run midnight to midnight in {data.timezone}. Counts start {new Date(data.coverageStart).toLocaleDateString()}.</p>
                    {data.demoDataset && <Notice kind="warning">These numbers include generated demonstration data.</Notice>}
                    <div className="metric-grid">
                        {keys.map(key => {
                            const values = data.buckets.map(bucket => bucket.values[key] ?? 0)
                            const total = values.reduce((sum, value) => sum + value, 0)
                            const versus = change(total, data.comparison?.[key])
                            return (
                                <div className="metric" key={key}>
                                    <span className="secondary">{label(key)}</span>
                                    <span className="value">{number.format(total)}</span>
                                    {versus && <span className="small">{versus}</span>}
                                    <BarChart values={values} title={`${label(key)} per day`} />
                                    <span className="definition">{data.definitions[key]}</span>
                                </div>
                            )
                        })}
                    </div>
                    <details>
                        <summary>Show the numbers as a table</summary>
                        <div className="table-wrap" role="region" aria-label="Activity by day" tabIndex={0}>
                            <table className="data">
                                <thead><tr><th scope="col">Day</th>{keys.map(key => <th scope="col" key={key}>{label(key)}</th>)}</tr></thead>
                                <tbody>
                                    {data.buckets.map(bucket => (
                                        <tr key={bucket.start}><th scope="row">{day.format(new Date(bucket.start))}</th>{keys.map(key => <td key={key}>{number.format(bucket.values[key] ?? 0)}</td>)}</tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </details>
                </>
            )}
        </div>
    )
}
