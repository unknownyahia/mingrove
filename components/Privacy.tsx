import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { useState } from "react"
import { api, downloadFile } from "@/lib/client/api"
import { usePagedList } from "@/lib/client/hooks"
import { useSession } from "@/lib/client/session"
import type { DeletionDto, ExportDto } from "@/lib/client/types"
import { Button, ConfirmDialog, ErrorNotice, Notice, Spinner, TextField, Time, useToast } from "./ui"

// Data export and deletion (D-14, D-13): used by members in Settings and by
// restricted owners on the account status page.

const STATE_LABEL: Record<ExportDto["state"], string> = {
    QUEUED: "Waiting to start",
    RUNNING: "Preparing",
    READY: "Ready to download",
    FAILED: "Failed",
    CANCELED: "Canceled",
    EXPIRED: "Expired"
}

const bytes = new Intl.NumberFormat(undefined, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 })

export function ExportPanel() {
    const { requireFresh } = useSession()
    const queryClient = useQueryClient()
    const toast = useToast()
    const list = usePagedList<ExportDto>(["exports"], "/api/account/exports?limit=10")
    const busy = list.items.some(item => item.state === "QUEUED" || item.state === "RUNNING")
    const request = useMutation({
        mutationFn: () => requireFresh(() => api.post<ExportDto>("/api/account/exports", {})),
        onSuccess: () => {
            toast("success", "Export requested. We'll email you when it's ready.")
            void queryClient.invalidateQueries({ queryKey: ["exports"] })
        }
    })
    const download = useMutation({
        mutationFn: (item: ExportDto) => requireFresh(() => downloadFile(`/api/account/exports/${item.id}/download`, `mingrove-export-${item.id}.zip`))
    })
    return (
        <section className="card stack" aria-labelledby="export-title">
            <div className="row-between">
                <h2 id="export-title" className="section-title">Download your data</h2>
                {busy && <Button kind="ghost" className="small-button" onClick={() => void list.refetch()}>Refresh</Button>}
            </div>
            <p className="secondary">A ZIP file with your profile, posts, replies, likes, follows and images. It's usually ready within a few minutes, and you can download it for 24 hours.</p>
            <div className="row">
                <Button pending={request.isPending} disabled={busy} onClick={() => request.mutate()}>Request export</Button>
            </div>
            <ErrorNotice error={request.error ?? download.error} />
            {list.isPending && <Spinner />}
            {list.items.length > 0 && (
                <div className="table-wrap" role="region" aria-label="Your exports" tabIndex={0}>
                    <table className="data">
                        <thead><tr><th scope="col">Requested</th><th scope="col">Status</th><th scope="col">Size</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
                        <tbody>
                            {list.items.map(item => (
                                <tr key={item.id}>
                                    <td><Time iso={item.createdAt} /></td>
                                    <td>{STATE_LABEL[item.state]}{item.errorCode === "EXPORT_TOO_LARGE" ? " (too large)" : ""}</td>
                                    <td>{item.byteSize ? bytes.format(item.byteSize / 1_000_000) : "—"}</td>
                                    <td>
                                        {item.state === "READY" && (
                                            <Button kind="secondary" className="small-button" pending={download.isPending && download.variables?.id === item.id} onClick={() => download.mutate(item)}>
                                                <Download aria-hidden />Download
                                            </Button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    )
}

export function DeletionPanel() {
    const { requireFresh, leave } = useSession()
    const [open, setOpen] = useState(false)
    const [typed, setTyped] = useState("")
    const request = useMutation({
        mutationFn: () => requireFresh(() => api.post<DeletionDto>("/api/account/deletion", { confirm: "DELETE" })),
        onSuccess: deletion => {
            setOpen(false)
            void leave(`/login?deleted=${encodeURIComponent(deletion.graceEndsAt)}`)
        }
    })
    return (
        <section className="card stack" aria-labelledby="delete-title">
            <h2 id="delete-title" className="section-title">Delete your account</h2>
            <p className="secondary">Your account is hidden at once and permanently deleted after 14 days. Sign in before then to cancel. Download your data first if you want to keep it.</p>
            <div className="row"><Button kind="danger-outline" onClick={() => setOpen(true)}>Delete account</Button></div>
            {open && (
                <ConfirmDialog
                    title="Delete your account?"
                    danger
                    confirmLabel="Delete account"
                    pending={request.isPending}
                    error={request.error}
                    onCancel={() => { setOpen(false); setTyped("") }}
                    onConfirm={() => { if (typed === "DELETE") request.mutate() }}
                    body={(
                        <div className="stack">
                            <p>You'll be signed out everywhere. After 14 days your profile, posts, replies, likes, follows and images are deleted and can't be recovered.</p>
                            <TextField label="Type DELETE to confirm" name="confirm" value={typed} onChange={setTyped} autoComplete="off" />
                        </div>
                    )}
                />
            )}
        </section>
    )
}

export function DeletionNotice({ graceEndsAt }: { graceEndsAt: string }) {
    return <Notice kind="warning" title="Deletion scheduled">Your account will be permanently deleted on {new Date(graceEndsAt).toLocaleString()}.</Notice>
}
