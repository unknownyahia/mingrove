import Link from "next/link"
import { useRouter } from "next/router"
import { useState } from "react"
import { AuthLayout } from "@/components/AuthLayout"
import { Button, ConfirmDialog, ErrorNotice, Notice, TextField } from "@/components/ui"
import { api } from "@/lib/client/api"
import { routeForView } from "@/lib/client/routes"
import { useSession } from "@/lib/client/session"
import type { AuthView } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Two-step verification",
    body: "Enter the six-digit code from your authenticator app.",
    code: "Authenticator code",
    verify: "Verify",
    useRecovery: "Use a recovery code instead",
    useCode: "Use an authenticator code instead",
    recovery: "Recovery code",
    recoveryHint: "Each recovery code works once.",
    lost: "Lost your authenticator and recovery codes?",
    lostTitle: "Recover without your authenticator?",
    lostBody: "We'll email you a recovery link. For your safety it starts working after 72 hours, and you'll need your password to use it. Signing in normally before then cancels the recovery; the wait protects you if someone else has your password.",
    lostConfirm: "Email me a recovery link",
    lostSent: (when: string) => `Check your email. The recovery link starts working on ${when}.`,
    cancel: "Use a different account"
}

export const getServerSideProps = guard("any", async view => (view.state === "CHALLENGE" && view.next === "VERIFY_FACTOR" ? {} : { notFound: true }))

export default function ChallengePage() {
    const router = useRouter()
    const { setView } = useSession()
    const [mode, setMode] = useState<"code" | "recovery">("code")
    const [code, setCode] = useState("")
    const [recoveryCode, setRecoveryCode] = useState("")
    const [pending, setPending] = useState(false)
    const [error, setError] = useState<unknown>(null)
    const [lostOpen, setLostOpen] = useState(false)
    const [lostPending, setLostPending] = useState(false)
    const [lostError, setLostError] = useState<unknown>(null)
    const [notBefore, setNotBefore] = useState<string | null>(null)

    async function submit(event: React.FormEvent) {
        event.preventDefault()
        setPending(true)
        setError(null)
        try {
            const view = mode === "code"
                ? await api.post<AuthView>("/api/auth/mfa/challenge", { code })
                : await api.post<AuthView>("/api/auth/mfa/recovery", { recoveryCode: recoveryCode.trim() })
            setView(view)
            await router.push(routeForView(view, typeof router.query.next === "string" ? router.query.next : null))
        } catch (caught) {
            setError(caught)
            setCode("")
        } finally {
            setPending(false)
        }
    }

    async function startRecovery() {
        setLostPending(true)
        setLostError(null)
        try {
            const started = await api.post<{ accepted: true; notBefore: string }>("/api/auth/mfa/lost", {})
            setNotBefore(started.notBefore)
            setLostOpen(false)
        } catch (caught) {
            setLostError(caught)
        } finally {
            setLostPending(false)
        }
    }

    return (
        <AuthLayout title={t.title} footer={<Link href="/login">{t.cancel}</Link>}>
            {notBefore && <Notice kind="success">{t.lostSent(new Date(notBefore).toLocaleString())}</Notice>}
            <form className="stack" onSubmit={submit}>
                {mode === "code" ? (
                    <>
                        <p className="secondary">{t.body}</p>
                        <TextField label={t.code} name="code" inputMode="numeric" autoComplete="one-time-code" className="code-input" value={code} onChange={value => setCode(value.replace(/\D/g, "").slice(0, 6))} required autoFocus />
                    </>
                ) : (
                    <TextField label={t.recovery} name="recoveryCode" autoComplete="off" value={recoveryCode} onChange={setRecoveryCode} hint={t.recoveryHint} required autoFocus />
                )}
                <ErrorNotice error={error} />
                <Button type="submit" pending={pending} disabled={mode === "code" ? code.length !== 6 : recoveryCode.trim().length < 10}>{t.verify}</Button>
            </form>
            <Button kind="ghost" onClick={() => { setMode(mode === "code" ? "recovery" : "code"); setError(null) }}>{mode === "code" ? t.useRecovery : t.useCode}</Button>
            <Button kind="ghost" onClick={() => setLostOpen(true)}>{t.lost}</Button>
            {lostOpen && <ConfirmDialog title={t.lostTitle} body={t.lostBody} confirmLabel={t.lostConfirm} pending={lostPending} error={lostError} onConfirm={() => void startRecovery()} onCancel={() => setLostOpen(false)} />}
        </AuthLayout>
    )
}
