import { useMutation, useQueryClient } from "@tanstack/react-query"
import Head from "next/head"
import { useRef, useState } from "react"
import { AdminNav } from "@/components/AdminNav"
import { AppShell } from "@/components/AppShell"
import { Button, ConfirmDialog, EmptyState, ErrorNotice, LoadMore, Notice, Spinner, TextField, Time } from "@/components/ui"
import { api, newIdempotencyKey } from "@/lib/client/api"
import { usePagedList } from "@/lib/client/hooks"
import { useSession } from "@/lib/client/session"
import type { InviteDto, InviteIssued } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

export const getServerSideProps = guard("admin")

const STATE: Record<InviteDto["state"], string> = { AVAILABLE: "Available", USED: "Used", EXPIRED: "Expired", REVOKED: "Revoked" }

export default function InvitesPage() {
    const queryClient = useQueryClient()
    const { requireFresh } = useSession()
    const [email, setEmail] = useState("")
    const [issued, setIssued] = useState<InviteIssued | null>(null)
    const [revoking, setRevoking] = useState<string | null>(null)
    const key = useRef(newIdempotencyKey())
    const list = usePagedList<InviteDto>(["admin", "invites"], "/api/admin/invites?limit=25")
    const issue = useMutation({
        mutationFn: () => requireFresh(() => api.post<InviteIssued>("/api/admin/invites", email.trim() ? { intendedEmail: email.trim() } : {}, { idempotencyKey: key.current })),
        onSuccess: result => {
            setIssued(result)
            setEmail("")
            key.current = newIdempotencyKey()
            void queryClient.invalidateQueries({ queryKey: ["admin", "invites"] })
        }
    })
    const revoke = useMutation({
        mutationFn: (id: string) => requireFresh(() => api.delete(`/api/admin/invites/${id}`)),
        onSuccess: () => {
            setRevoking(null)
            void queryClient.invalidateQueries({ queryKey: ["admin", "invites"] })
        }
    })
    return (
        <AppShell title="Invitations" rail={false} wide>
            <Head><title>Invitations · Mingrove staff</title></Head>
            <h1>Administration</h1>
            <AdminNav />
            <section className="card stack" aria-labelledby="issue-title">
                <h2 id="issue-title" className="section-title">Invite someone</h2>
                <p className="secondary">An invitation works once and expires after 72 hours. If you enter an email, only that address can use it, and we email the link.</p>
                <form className="stack" onSubmit={event => { event.preventDefault(); issue.mutate() }}>
                    <TextField label="Email (optional)" name="intendedEmail" type="email" value={email} onChange={setEmail} autoComplete="off" />
                    <ErrorNotice error={issue.error} />
                    <div className="row"><Button type="submit" pending={issue.isPending}>Create invitation</Button></div>
                </form>
                {issued && (
                    <Notice kind="success" title="Invitation created" onDismiss={() => setIssued(null)}>
                        {issued.inviteUrl ? (
                            <div className="stack-tight">
                                <span>Share this link. It's shown only once.</span>
                                <code className="secret">{issued.inviteUrl}</code>
                                <div><Button kind="secondary" className="small-button" onClick={() => void navigator.clipboard?.writeText(issued.inviteUrl!)}>Copy link</Button></div>
                            </div>
                        ) : <span>We've emailed the invitation link.</span>}
                    </Notice>
                )}
            </section>
            {list.isPending && <Spinner />}
            <ErrorNotice error={list.error ?? revoke.error} onRetry={list.error ? () => void list.refetch() : undefined} />
            {!list.isPending && !list.error && list.items.length === 0 && <div className="card-flat"><EmptyState title="No invitations yet" /></div>}
            {list.items.length > 0 && (
                <div className="card-flat table-wrap" role="region" aria-label="Invitations" tabIndex={0}>
                    <table className="data">
                        <thead><tr><th scope="col">Created</th><th scope="col">Status</th><th scope="col">For</th><th scope="col">Expires</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
                        <tbody>
                            {list.items.map(invite => (
                                <tr key={invite.id}>
                                    <td><Time iso={invite.createdAt} /></td>
                                    <td>{STATE[invite.state]}</td>
                                    <td>{invite.emailBound ? "A specific email" : "Anyone with the link"}</td>
                                    <td><Time iso={invite.expiresAt} /></td>
                                    <td>{invite.state === "AVAILABLE" && <Button kind="secondary" className="small-button" onClick={() => setRevoking(invite.id)}>Revoke</Button>}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <LoadMore hasMore={Boolean(list.hasNextPage)} pending={list.isFetchingNextPage} onLoad={() => void list.fetchNextPage()} />
            {revoking && <ConfirmDialog title="Revoke this invitation?" body="The link stops working at once." confirmLabel="Revoke" danger pending={revoke.isPending} error={revoke.error} onConfirm={() => revoke.mutate(revoking)} onCancel={() => setRevoking(null)} />}
        </AppShell>
    )
}
