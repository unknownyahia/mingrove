import Head from "next/head"
import { useRouter } from "next/router"
import { useState } from "react"
import { AdminNav } from "@/components/AdminNav"
import { AppShell } from "@/components/AppShell"
import { Button, EmptyState, ErrorNotice, LoadMore, Spinner, Time } from "@/components/ui"
import { usePagedList } from "@/lib/client/hooks"
import type { AuditDto } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

export const getServerSideProps = guard("admin")

export default function AuditPage() {
    const router = useRouter()
    const action = typeof router.query.action === "string" ? router.query.action : ""
    const [input, setInput] = useState(action)
    const params = new URLSearchParams({ limit: "50" })
    if (action) params.set("action", action)
    const list = usePagedList<AuditDto>(["admin", "audit", action], `/api/admin/audit?${params}`)
    return (
        <AppShell title="Audit log" rail={false} wide>
            <Head><title>Audit log · Mingrove staff</title></Head>
            <h1>Administration</h1>
            <AdminNav />
            <p className="secondary">Staff actions are kept for 365 days. Members appear as pseudonyms unless their account still exists.</p>
            <form className="row" onSubmit={event => { event.preventDefault(); void router.push({ pathname: "/admin/audit", query: input.trim() ? { action: input.trim().toUpperCase() } : {} }) }}>
                <div className="field grow">
                    <label htmlFor="audit-action">Filter by action</label>
                    <input id="audit-action" className="input" value={input} onChange={event => setInput(event.target.value)} placeholder="For example SUSPEND or ACCOUNT_LOOKUP" maxLength={60} />
                </div>
                <Button type="submit" kind="secondary">Filter</Button>
            </form>
            {list.isPending && <Spinner />}
            <ErrorNotice error={list.error} onRetry={() => void list.refetch()} />
            {!list.isPending && !list.error && list.items.length === 0 && <div className="card-flat"><EmptyState title="No audit entries" /></div>}
            {list.items.length > 0 && (
                <div className="card-flat table-wrap" role="region" aria-label="Audit log" tabIndex={0}>
                    <table className="data">
                        <thead><tr><th scope="col">When</th><th scope="col">Staff member</th><th scope="col">Action</th><th scope="col">Target</th><th scope="col">Reason</th></tr></thead>
                        <tbody>
                            {list.items.map(entry => (
                                <tr key={entry.id}>
                                    <td><Time iso={entry.createdAt} /></td>
                                    <td>{entry.actor.label}</td>
                                    <td><code>{entry.action}</code></td>
                                    {/* The reference already names its kind, as in post:…; showing the kind too repeated it (P-041). */}
                                    <td>{entry.targetRef}</td>
                                    <td className="user-text">{entry.reason ?? "—"}</td>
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
