import { useMutation } from "@tanstack/react-query"
import Head from "next/head"
import Link from "next/link"
import { useRouter } from "next/router"
import { AuthLayout } from "@/components/AuthLayout"
import { DeletionNotice, DeletionPanel, ExportPanel } from "@/components/Privacy"
import { Button, ErrorNotice, Notice } from "@/components/ui"
import { api } from "@/lib/client/api"
import { routeForView } from "@/lib/client/routes"
import { useSession } from "@/lib/client/session"
import type { AuthView } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Your account",
    active: "Your account is active.",
    home: "Go to your feed",
    deactivated: "Your account is deactivated",
    deactivatedBody: "Your profile, posts and replies are hidden. Reactivate to use Mingrove again.",
    reactivate: "Reactivate account",
    pending: "Your account is scheduled for deletion",
    pendingBody: "Cancel the deletion to keep your account.",
    cancel: "Cancel deletion",
    suspended: "Your account is suspended",
    suspendedBody: "A moderator suspended this account, so it can't post or interact, and others can't see it. You can still download your data or delete your account.",
    signOut: "Sign out"
}

export const getServerSideProps = guard("restricted")

export default function AccountStatusPage() {
    const router = useRouter()
    const { view, setView, refresh, signOut } = useSession()
    const reactivate = useMutation({
        mutationFn: () => api.post<AuthView>("/api/account/reactivate", {}),
        onSuccess: next => {
            setView(next)
            void router.push(routeForView(next))
        }
    })
    const cancel = useMutation({
        mutationFn: () => api.post<{ lifecycle: string }>("/api/account/deletion/cancel", {}),
        onSuccess: async () => {
            const next = await refresh()
            if (next.state !== "RESTRICTED") void router.push(routeForView(next))
        }
    })
    if (view.state === "MEMBER") {
        return <AuthLayout title={t.title}><Notice kind="success">{t.active}</Notice><Link className="button" href="/">{t.home}</Link></AuthLayout>
    }
    if (view.state !== "RESTRICTED") return null
    const status = view.accountStatus
    const suspended = status.moderation === "SUSPENDED"
    return (
        <>
            <Head><title>{`${t.title} · Mingrove`}</title></Head>
            <AuthLayout title={t.title} footer={<button type="button" className="button ghost" onClick={() => void signOut()}>{t.signOut}</button>}
                after={status.lifecycle !== "DELETION_PENDING" ? <><ExportPanel /><DeletionPanel /></> : undefined}>
                {suspended && <Notice kind="warning" title={t.suspended}>{t.suspendedBody}</Notice>}
                {status.lifecycle === "DELETION_PENDING" && (
                    <div className="stack">
                        {status.deletionGraceEndsAt && <DeletionNotice graceEndsAt={status.deletionGraceEndsAt} />}
                        {view.next === "CANCEL_DELETION" && (
                            <>
                                <p>{t.pendingBody}</p>
                                <Button pending={cancel.isPending} onClick={() => cancel.mutate()}>{t.cancel}</Button>
                                <ErrorNotice error={cancel.error} />
                            </>
                        )}
                    </div>
                )}
                {status.lifecycle === "DEACTIVATED" && view.next === "REACTIVATE" && (
                    <div className="stack">
                        <Notice kind="info" title={t.deactivated}>{t.deactivatedBody}</Notice>
                        <Button pending={reactivate.isPending} onClick={() => reactivate.mutate()}>{t.reactivate}</Button>
                        <ErrorNotice error={reactivate.error} />
                    </div>
                )}
            </AuthLayout>
        </>
    )
}
