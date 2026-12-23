import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft } from "lucide-react"
import Head from "next/head"
import Link from "next/link"
import { useState } from "react"
import { AdminNav, REASON_LABEL, STATE_LABEL, STATE_TONE } from "@/components/AdminNav"
import { AppShell } from "@/components/AppShell"
import { Button, Dialog, ErrorNotice, Notice, Spinner, TextArea, Time, useToast } from "@/components/ui"
import { api, ApiError, newIdempotencyKey } from "@/lib/client/api"
import { useSession } from "@/lib/client/session"
import type { ReportDto, StaffAccountStatusDto } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

export const getServerSideProps = guard<{ id: string }>("staff", async (_view, ctx) => {
    const id = String(ctx.params?.id ?? "")
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { notFound: true }
    return { id }
})

type Action = "resolve" | "dismiss" | "hide" | "suspend"

const TITLES: Record<Action, string> = {
    resolve: "Resolve report",
    dismiss: "Dismiss report",
    hide: "Hide reported content",
    suspend: "Suspend member"
}

export default function ReportDetailPage({ id }: { id: string }) {
    const toast = useToast()
    const queryClient = useQueryClient()
    const { requireFresh } = useSession()
    const [action, setAction] = useState<Action | null>(null)
    const [note, setNote] = useState("")
    const report = useQuery({ queryKey: ["admin", "report", id], queryFn: ({ signal }) => api.get<ReportDto>(`/api/admin/reports/${id}`, signal) })
    const done = (message: string) => {
        toast("success", message)
        setAction(null)
        setNote("")
        void queryClient.invalidateQueries({ queryKey: ["admin"] })
    }
    const review = useMutation({
        mutationFn: (state: "IN_REVIEW" | "RESOLVED" | "DISMISSED") => requireFresh(() => api.patch<ReportDto>(`/api/admin/reports/${id}`, {
            state, expectedUpdatedAt: report.data!.updatedAt, ...(state !== "IN_REVIEW" ? { resolutionNote: note } : {})
        })),
        onSuccess: updated => {
            queryClient.setQueryData(["admin", "report", id], updated)
            done(`Report ${STATE_LABEL[updated.state].toLowerCase()}.`)
        }
    })
    const hide = useMutation({
        mutationFn: () => {
            const key = newIdempotencyKey()
            return requireFresh(() => api.post("/api/admin/moderation/actions", {
                targetKind: report.data!.targetKind, targetId: report.data!.target.id, action: "HIDE", reason: note, reportId: id
            }, { idempotencyKey: key }))
        },
        onSuccess: () => done("Content hidden.")
    })
    const suspend = useMutation({
        mutationFn: async () => {
            const targetId = report.data!.target.id
            const status = await api.get<StaffAccountStatusDto>(`/api/admin/users/${targetId}`)
            return requireFresh(() => api.patch<StaffAccountStatusDto>(`/api/admin/users/${targetId}`, { moderation: "SUSPENDED", reason: note, expectedUpdatedAt: status.updatedAt }))
        },
        onSuccess: () => done("Member suspended.")
    })
    const data = report.data
    const pending = review.isPending || hide.isPending || suspend.isPending
    const error = review.error ?? hide.error ?? suspend.error
    const stale = error instanceof ApiError && error.code === "STALE_VERSION"
    function confirm() {
        if (action === "resolve") review.mutate("RESOLVED")
        if (action === "dismiss") review.mutate("DISMISSED")
        if (action === "hide") hide.mutate()
        if (action === "suspend") suspend.mutate()
    }
    // Every decision carries its reason (D-37); a hide or suspension reason is
    // also emailed to the member (D-36).
    const memberSeesReason = action === "hide" || action === "suspend"
    return (
        <AppShell title="Report" rail={false} wide>
            <Head><title>Report · Mingrove staff</title></Head>
            <h1>Moderation</h1>
            <AdminNav />
            <Link href="/admin/reports" className="back-link"><ArrowLeft aria-hidden size={18} />All reports</Link>
            {report.isPending && <Spinner />}
            <ErrorNotice error={report.error} onRetry={() => void report.refetch()} />
            {data && (
                <section className="card stack" aria-labelledby="report-title">
                    <div className="row-between">
                        <h2 id="report-title" className="section-title">{REASON_LABEL[data.reason]} · {data.targetKind === "USER" ? "member" : data.targetKind === "POST" ? "post" : "reply"}</h2>
                        <span className={`badge dot ${STATE_TONE[data.state] ?? ""}`}>{STATE_LABEL[data.state]}</span>
                    </div>
                    <dl className="stack-tight">
                        <dt className="label">Reported content</dt>
                        <dd className="user-text" dir="auto">{data.target.available ? data.target.excerpt ?? "—" : "No longer available"}</dd>
                        {data.targetKind === "USER" && data.target.id && <dd><Link href={`/admin/users?id=${data.target.id}`}>Open account status</Link></dd>}
                        {data.targetKind === "POST" && data.target.id && data.target.available && <dd><Link href={`/post/${data.target.id}`}>Open post</Link></dd>}
                        <dt className="label">Reporter's explanation</dt>
                        <dd className="user-text" dir="auto">{data.explanation ?? "None given"}</dd>
                        <dt className="label">Reported by</dt>
                        <dd>{data.reporter?.username ? `@${data.reporter.username}` : "Account no longer available"}</dd>
                        <dt className="label">Received</dt>
                        <dd><Time iso={data.createdAt} /></dd>
                        {data.reviewer && <><dt className="label">Reviewer</dt><dd>{data.reviewer.label}</dd></>}
                        {data.resolutionNote && <><dt className="label">Resolution note</dt><dd className="user-text">{data.resolutionNote}</dd></>}
                    </dl>
                    {stale && <Notice kind="warning">Someone else changed this report. The latest version is shown; check it before acting.</Notice>}
                    <div className="row">
                        {data.state === "PENDING" && <Button kind="secondary" pending={review.isPending && review.variables === "IN_REVIEW"} onClick={() => review.mutate("IN_REVIEW")}>Take this report</Button>}
                        {data.capabilities.canHideTarget && <Button kind="secondary" onClick={() => setAction("hide")}>Hide content</Button>}
                        {data.capabilities.canSuspendTarget && <Button kind="danger-outline" onClick={() => setAction("suspend")}>Suspend member</Button>}
                        {data.capabilities.canResolve && <Button onClick={() => setAction("resolve")}>Resolve</Button>}
                        {data.capabilities.canDismiss && <Button kind="secondary" onClick={() => setAction("dismiss")}>Dismiss</Button>}
                    </div>
                    {!action && <ErrorNotice error={error} />}
                </section>
            )}
            {action && data && (
                <Dialog title={TITLES[action]} onClose={() => setAction(null)} actions={(
                    <>
                        <Button kind="secondary" onClick={() => setAction(null)}>Cancel</Button>
                        <Button kind={action === "suspend" ? "danger" : "primary"} pending={pending} disabled={!note.trim()} onClick={confirm}>{TITLES[action]}</Button>
                    </>
                )}>
                    <p className="secondary">{memberSeesReason
                        ? "The member is emailed this reason, and it is recorded in the audit log. Don't name who reported it."
                        : "Say why. The note is kept with the report and recorded in the audit log."}</p>
                    <TextArea label={memberSeesReason ? "Reason" : "Note"} name="note" value={note} onChange={setNote} max={300} />
                    <ErrorNotice error={error} />
                </Dialog>
            )}
        </AppShell>
    )
}
