import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import Head from "next/head"
import { useRouter } from "next/router"
import { useState } from "react"
import { AdminNav } from "@/components/AdminNav"
import { AppShell } from "@/components/AppShell"
import { Button, Dialog, EmptyState, ErrorNotice, LoadMore, Notice, Spinner, TextArea, Time, useToast } from "@/components/ui"
import { api, ApiError } from "@/lib/client/api"
import { usePagedList } from "@/lib/client/hooks"
import { useMember, useSession } from "@/lib/client/session"
import type { StaffAccountStatusDto } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

export const getServerSideProps = guard("staff")

const LIFECYCLE: Record<StaffAccountStatusDto["lifecycle"], string> = {
    PENDING_EMAIL: "Email not confirmed",
    PENDING_MFA: "Setting up",
    ACTIVE: "Active",
    DEACTIVATED: "Deactivated",
    DELETION_PENDING: "Deletion pending"
}
const ROLE: Record<StaffAccountStatusDto["role"], string> = { MEMBER: "Member", MODERATOR: "Moderator", ADMIN: "Administrator" }

type Change = { kind: "moderation"; value: "CLEAR" | "SUSPENDED" } | { kind: "role"; value: StaffAccountStatusDto["role"] } | { kind: "sessions" }

function AccountPanel({ id }: { id: number }) {
    const me = useMember()
    const toast = useToast()
    const queryClient = useQueryClient()
    const { requireFresh } = useSession()
    const [change, setChange] = useState<Change | null>(null)
    const [reason, setReason] = useState("")
    const status = useQuery({ queryKey: ["admin", "account", id], queryFn: ({ signal }) => api.get<StaffAccountStatusDto>(`/api/admin/users/${id}`, signal) })
    const mutation = useMutation({
        mutationFn: async (next: Change) => {
            if (next.kind === "sessions") return requireFresh(() => api.post<{ revokedCount: number }>("/api/admin/sessions/revoke", { userId: id, reason }))
            const body = next.kind === "moderation" ? { moderation: next.value } : { role: next.value }
            return requireFresh(() => api.patch<StaffAccountStatusDto>(`/api/admin/users/${id}`, { ...body, reason, expectedUpdatedAt: status.data!.updatedAt }))
        },
        onSuccess: result => {
            if ("revokedCount" in result) toast("success", `Signed out ${result.revokedCount} session${result.revokedCount === 1 ? "" : "s"}.`)
            else {
                queryClient.setQueryData(["admin", "account", id], result)
                toast("success", "Account updated.")
            }
            void queryClient.invalidateQueries({ queryKey: ["admin", "accounts"] })
            setChange(null)
            setReason("")
        }
    })
    if (status.isPending) return <Spinner />
    if (status.error) return <ErrorNotice error={status.error} onRetry={() => void status.refetch()} />
    const data = status.data
    const admin = me?.role === "ADMIN"
    const self = me?.id === data.id
    const canModerate = !self && (admin || data.role === "MEMBER")
    const stale = mutation.error instanceof ApiError && mutation.error.code === "STALE_VERSION"
    const title = change?.kind === "sessions" ? "Sign out all sessions" : change?.kind === "role" ? `Make ${ROLE[change.value].toLowerCase()}` : change?.value === "SUSPENDED" ? "Suspend account" : "Lift suspension"
    return (
        <section className="card stack" aria-labelledby="account-title">
            <div className="row-between">
                <h2 id="account-title" className="section-title" dir="auto">{data.displayName} <span className="handle">@{data.username}</span></h2>
                <span className={`badge ${data.moderation === "SUSPENDED" ? "bad" : "good"}`}>{data.moderation === "SUSPENDED" ? "Suspended" : "Not suspended"}</span>
            </div>
            <dl className="row">
                <div className="stack-tight"><dt className="label">Role</dt><dd>{ROLE[data.role]}</dd></div>
                <div className="stack-tight"><dt className="label">Account</dt><dd>{LIFECYCLE[data.lifecycle]}</dd></div>
                <div className="stack-tight"><dt className="label">Joined</dt><dd><Time iso={data.createdAt} /></dd></div>
            </dl>
            {self && <Notice kind="info">This is your own account. Another staff member has to change it.</Notice>}
            {stale && <Notice kind="warning">This account changed since you opened it. Check the latest status before acting.</Notice>}
            <div className="row">
                {canModerate && data.moderation === "CLEAR" && <Button kind="danger-outline" onClick={() => setChange({ kind: "moderation", value: "SUSPENDED" })}>Suspend</Button>}
                {canModerate && data.moderation === "SUSPENDED" && <Button kind="secondary" onClick={() => setChange({ kind: "moderation", value: "CLEAR" })}>Lift suspension</Button>}
                {admin && !self && (["MEMBER", "MODERATOR", "ADMIN"] as const).filter(role => role !== data.role).map(role => (
                    <Button key={role} kind="secondary" onClick={() => setChange({ kind: "role", value: role })}>Make {ROLE[role].toLowerCase()}</Button>
                ))}
                {admin && !self && <Button kind="secondary" onClick={() => setChange({ kind: "sessions" })}>Sign out everywhere</Button>}
            </div>
            {change && (
                <Dialog title={title} onClose={() => setChange(null)} actions={(
                    <>
                        <Button kind="secondary" onClick={() => setChange(null)}>Cancel</Button>
                        <Button kind={change.kind === "moderation" && change.value === "SUSPENDED" ? "danger" : "primary"} pending={mutation.isPending} disabled={!reason.trim()} onClick={() => mutation.mutate(change)}>{title}</Button>
                    </>
                )}>
                    <p className="secondary">{change.kind === "moderation"
                        ? "The member is emailed this reason, and it is recorded in the audit log. Don't name anyone who reported them."
                        : "The reason is recorded in the audit log."}</p>
                    <TextArea label="Reason" name="reason" value={reason} onChange={setReason} max={300} />
                    <ErrorNotice error={mutation.error} />
                </Dialog>
            )}
        </section>
    )
}

export default function AccountsPage() {
    const router = useRouter()
    const q = typeof router.query.q === "string" ? router.query.q : ""
    const selected = typeof router.query.id === "string" && /^\d+$/.test(router.query.id) ? Number(router.query.id) : null
    const [input, setInput] = useState(q)
    const list = usePagedList<StaffAccountStatusDto>(["admin", "accounts", q], q.trim().length >= 2 ? `/api/admin/users?q=${encodeURIComponent(q.trim())}&limit=20` : null)
    return (
        <AppShell title="Accounts" rail={false} wide>
            <Head><title>Accounts · Mingrove staff</title></Head>
            <h1>Moderation</h1>
            <AdminNav />
            <form role="search" className="field" onSubmit={event => { event.preventDefault(); void router.push({ pathname: "/admin/users", query: { q: input.trim() } }) }}>
                <label htmlFor="account-search">Find an account by handle or display name</label>
                <div className="input-group">
                    <input id="account-search" className="input" type="search" value={input} onChange={event => setInput(event.target.value)} minLength={2} maxLength={80} />
                    <Button type="submit" disabled={input.trim().length < 2}>Search</Button>
                </div>
                <span className="hint">Each search is recorded in the audit log.</span>
            </form>
            {selected && <AccountPanel id={selected} />}
            {q && list.isPending && <Spinner />}
            <ErrorNotice error={list.error} onRetry={() => void list.refetch()} />
            {q && !list.isPending && !list.error && list.items.length === 0 && <div className="card-flat"><EmptyState title="No matching accounts" /></div>}
            {list.items.length > 0 && (
                <div className="card-flat table-wrap" role="region" aria-label="Accounts" tabIndex={0}>
                    <table className="data">
                        <thead><tr><th scope="col">Account</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Moderation</th></tr></thead>
                        <tbody>
                            {list.items.map(account => (
                                <tr key={account.id}>
                                    <td><a href={`/admin/users?${new URLSearchParams({ q, id: String(account.id) })}`} onClick={event => { event.preventDefault(); void router.push({ pathname: "/admin/users", query: { q, id: account.id } }) }} dir="auto">{account.displayName} <span className="handle">@{account.username}</span></a></td>
                                    <td>{ROLE[account.role]}</td>
                                    <td>{LIFECYCLE[account.lifecycle]}</td>
                                    <td>{account.moderation === "SUSPENDED" ? <span className="badge bad">Suspended</span> : "—"}</td>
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
