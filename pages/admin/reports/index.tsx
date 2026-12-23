import Head from "next/head"
import Link from "next/link"
import { useRouter } from "next/router"
import { AdminNav, REASON_LABEL, STATE_LABEL, STATE_TONE } from "@/components/AdminNav"
import { AppShell } from "@/components/AppShell"
import { EmptyState, ErrorNotice, LoadMore, Spinner, Time } from "@/components/ui"
import { usePagedList } from "@/lib/client/hooks"
import type { ReportDto } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

export const getServerSideProps = guard("staff")

const STATES = ["PENDING", "IN_REVIEW", "RESOLVED", "DISMISSED"] as const
const KINDS = ["", "USER", "POST", "COMMENT"] as const

export default function ReportQueuePage() {
    const router = useRouter()
    const state = STATES.find(value => value === router.query.state) ?? "PENDING"
    const kind = KINDS.find(value => value && value === router.query.targetKind) ?? ""
    const reason = typeof router.query.reason === "string" && router.query.reason in REASON_LABEL ? router.query.reason : ""
    const params = new URLSearchParams({ state, limit: "25" })
    if (kind) params.set("targetKind", kind)
    if (reason) params.set("reason", reason)
    const list = usePagedList<ReportDto>(["admin", "reports", state, kind, reason], `/api/admin/reports?${params}`)
    const setFilter = (key: string, value: string) => {
        const query: Record<string, string> = { state, ...(kind ? { targetKind: kind } : {}), ...(reason ? { reason } : {}) }
        if (value) query[key] = value
        else delete query[key]
        void router.push({ pathname: "/admin/reports", query })
    }
    return (
        <AppShell title="Reports" rail={false} wide>
            <Head><title>Reports · Mingrove staff</title></Head>
            <h1>Moderation</h1>
            <AdminNav />
            <div className="row filters">
                <div className="field">
                    <label htmlFor="filter-state">Status</label>
                    <select id="filter-state" className="select" value={state} onChange={event => setFilter("state", event.target.value)}>
                        {STATES.map(value => <option key={value} value={value}>{STATE_LABEL[value]}</option>)}
                    </select>
                </div>
                <div className="field">
                    <label htmlFor="filter-kind">Reported</label>
                    <select id="filter-kind" className="select" value={kind} onChange={event => setFilter("targetKind", event.target.value)}>
                        <option value="">Anything</option>
                        <option value="USER">Members</option>
                        <option value="POST">Posts</option>
                        <option value="COMMENT">Replies</option>
                    </select>
                </div>
                <div className="field">
                    <label htmlFor="filter-reason">Reason</label>
                    <select id="filter-reason" className="select" value={reason} onChange={event => setFilter("reason", event.target.value)}>
                        <option value="">Any reason</option>
                        {Object.entries(REASON_LABEL).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                    </select>
                </div>
            </div>
            {list.isPending && <Spinner />}
            <ErrorNotice error={list.error} onRetry={() => void list.refetch()} />
            {!list.isPending && !list.error && list.items.length === 0 && <div className="card-flat"><EmptyState title="No reports here" /></div>}
            {list.items.length > 0 && (
                <div className="card-flat table-wrap" role="region" aria-label="Reports" tabIndex={0}>
                    <table className="data">
                        <thead><tr><th scope="col">Reported</th><th scope="col">Reason</th><th scope="col">Content</th><th scope="col">Status</th><th scope="col">Received</th></tr></thead>
                        <tbody>
                            {list.items.map(report => (
                                <tr key={report.id}>
                                    <td><Link href={`/admin/reports/${report.id}`}>{report.targetKind === "USER" ? "Member" : report.targetKind === "POST" ? "Post" : "Reply"}</Link></td>
                                    <td><span className="chip">{REASON_LABEL[report.reason]}</span></td>
                                    <td className="user-text" dir="auto">{report.target.available ? report.target.excerpt ?? "—" : <span className="secondary">No longer available</span>}</td>
                                    <td><span className={`badge dot ${STATE_TONE[report.state] ?? ""}`}>{STATE_LABEL[report.state]}</span></td>
                                    <td><Time iso={report.createdAt} /></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <LoadMore hasMore={Boolean(list.hasNextPage)} pending={list.isFetchingNextPage} onLoad={() => void list.fetchNextPage()} />
        </AppShell>
    )
}
