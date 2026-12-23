import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import Head from "next/head"
import { useState } from "react"
import { AdminNav } from "@/components/AdminNav"
import { AppShell } from "@/components/AppShell"
import { Button, Dialog, ErrorNotice, Notice, Spinner, TextArea, Time, useToast } from "@/components/ui"
import { api } from "@/lib/client/api"
import { useSession } from "@/lib/client/session"
import type { FeatureControlDto } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

export const getServerSideProps = guard("admin")

const NAMES: Record<string, [string, string]> = {
    REGISTRATION: ["Registration", "New accounts, invited or not."],
    INVITES: ["Invitations", "Issuing new invitations."],
    UPLOADS: ["Image uploads", "Avatars and post images."],
    EXPORTS: ["Data exports", "New export requests. Ready exports stay downloadable."],
    SEARCH: ["Search", "People and post search."],
    NOTIFICATIONS_STREAM: ["Live notifications", "Instant inbox updates. The inbox still works without them."],
    ANALYTICS: ["Analytics", "Activity trends for members and staff."]
}

export default function ControlsPage() {
    const toast = useToast()
    const queryClient = useQueryClient()
    const { requireFresh } = useSession()
    const [target, setTarget] = useState<FeatureControlDto | null>(null)
    const [everyone, setEveryone] = useState(false)
    const [reason, setReason] = useState("")
    const controls = useQuery({ queryKey: ["admin", "controls"], queryFn: ({ signal }) => api.get<{ items: FeatureControlDto[] }>("/api/admin/controls", signal) })
    const change = useMutation({
        mutationFn: (control: FeatureControlDto) => requireFresh(() => api.patch<FeatureControlDto>("/api/admin/controls", {
            key: control.key, enabled: !control.configuredEnabled, expectedVersion: control.version, reason
        })),
        onSuccess: updated => {
            toast("success", `${NAMES[updated.key]?.[0] ?? updated.key} ${updated.configuredEnabled ? "enabled" : "paused"}.`)
            setTarget(null)
            setReason("")
            void queryClient.invalidateQueries({ queryKey: ["admin", "controls"] })
        },
        onError: () => void queryClient.invalidateQueries({ queryKey: ["admin", "controls"] })
    })
    const revokeAll = useMutation({
        mutationFn: () => requireFresh(() => api.post<{ revokedCount: number }>("/api/admin/sessions/revoke", { all: true, reason })),
        onSuccess: result => {
            toast("success", `Signed out ${result.revokedCount} sessions. Your own session stays active.`)
            setEveryone(false)
            setReason("")
        }
    })
    return (
        <AppShell title="Controls" rail={false} wide>
            <Head><title>Controls · Mingrove staff</title></Head>
            <h1>Administration</h1>
            <AdminNav />
            <p className="secondary">Pause a feature during an incident. Changes apply within a few seconds and are recorded in the audit log.</p>
            {controls.isPending && <Spinner />}
            <ErrorNotice error={controls.error} onRetry={() => void controls.refetch()} />
            {controls.data && (
                <div className="card-flat table-wrap" role="region" aria-label="Feature controls" tabIndex={0}>
                    <table className="data">
                        <thead><tr><th scope="col">Feature</th><th scope="col">Status</th><th scope="col">Changed</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
                        <tbody>
                            {controls.data.items.map(control => (
                                <tr key={control.key}>
                                    <td><strong>{NAMES[control.key]?.[0] ?? control.key}</strong><br /><span className="small secondary">{NAMES[control.key]?.[1]}</span></td>
                                    <td>
                                        <span className={`badge ${control.effectiveEnabled ? "good" : "bad"}`}>{control.effectiveEnabled ? "On" : "Paused"}</span>
                                        {control.reason && <div className="small secondary">{control.reason}</div>}
                                    </td>
                                    <td><Time iso={control.updatedAt} /></td>
                                    <td><Button kind={control.configuredEnabled ? "danger-outline" : "secondary"} className="small-button" onClick={() => setTarget(control)}>{control.configuredEnabled ? "Pause" : "Enable"}</Button></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            <section className="card stack" aria-labelledby="sessions-title">
                <h2 id="sessions-title" className="section-title">Sign everyone out</h2>
                <p className="secondary">Ends every session except yours, for example after a suspected credential leak. Members sign in again with their password and authenticator.</p>
                <div className="row"><Button kind="danger-outline" onClick={() => setEveryone(true)}>Sign everyone out</Button></div>
            </section>
            {(target || everyone) && (
                <Dialog title={target ? `${target.configuredEnabled ? "Pause" : "Enable"} ${NAMES[target.key]?.[0] ?? target.key}` : "Sign everyone out"} onClose={() => { setTarget(null); setEveryone(false) }} actions={(
                    <>
                        <Button kind="secondary" onClick={() => { setTarget(null); setEveryone(false) }}>Cancel</Button>
                        <Button kind={everyone || target?.configuredEnabled ? "danger" : "primary"} pending={change.isPending || revokeAll.isPending} disabled={!reason.trim()}
                            onClick={() => (target ? change.mutate(target) : revokeAll.mutate())}>Confirm</Button>
                    </>
                )}>
                    {target && !target.configuredEnabled && target.reason?.includes("emergency") && <Notice kind="warning">The deployment emergency flag also pauses this feature. Enabling it here has no effect until that flag is cleared.</Notice>}
                    <TextArea label="Reason" name="reason" value={reason} onChange={setReason} max={300} />
                    <ErrorNotice error={change.error ?? revokeAll.error} />
                </Dialog>
            )}
        </AppShell>
    )
}
