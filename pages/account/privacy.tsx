import { useMutation } from "@tanstack/react-query"
import Head from "next/head"
import { useState } from "react"
import { AccountNav } from "@/components/AccountNav"
import { AppShell } from "@/components/AppShell"
import { DeletionPanel, ExportPanel } from "@/components/Privacy"
import { Button, ConfirmDialog } from "@/components/ui"
import { api } from "@/lib/client/api"
import { useSession } from "@/lib/client/session"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Privacy and data",
    deactivate: "Deactivate your account",
    deactivateBody: "Your profile, posts and replies are hidden until you sign in again and reactivate. Nothing is deleted.",
    deactivateConfirm: "Deactivate",
    deactivateDialog: "You'll be signed out everywhere. Sign in at any time to reactivate your account."
}

export const getServerSideProps = guard("member")

export default function PrivacyPage() {
    const { requireFresh, leave } = useSession()
    const [open, setOpen] = useState(false)
    const deactivate = useMutation({
        mutationFn: () => requireFresh(() => api.post("/api/account/deactivate", { confirm: "DEACTIVATE" })),
        onSuccess: () => void leave("/login?deactivated=1")
    })
    return (
        <AppShell title={t.title} rail={false}>
            <Head><title>{`${t.title} · Mingrove`}</title></Head>
            <h1>Settings</h1>
            <AccountNav />
            <ExportPanel />
            <section className="card stack" aria-labelledby="deactivate-title">
                <h2 id="deactivate-title" className="section-title">{t.deactivate}</h2>
                <p className="secondary">{t.deactivateBody}</p>
                <div className="row"><Button kind="secondary" onClick={() => setOpen(true)}>{t.deactivateConfirm}</Button></div>
                {open && <ConfirmDialog title={`${t.deactivate}?`} body={t.deactivateDialog} confirmLabel={t.deactivateConfirm} pending={deactivate.isPending} error={deactivate.error} onConfirm={() => deactivate.mutate()} onCancel={() => setOpen(false)} />}
            </section>
            <DeletionPanel />
        </AppShell>
    )
}
