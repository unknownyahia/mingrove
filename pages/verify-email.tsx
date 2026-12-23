import Link from "next/link"
import { useState } from "react"
import { AuthLayout } from "@/components/AuthLayout"
import { Button, ErrorNotice, Notice, TextField } from "@/components/ui"
import { api } from "@/lib/client/api"
import { useFragment } from "@/lib/client/external"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Confirm your email",
    body: "Confirm that this email address is yours to finish creating your account.",
    missing: "This page needs the link from your email. Request a new one below.",
    confirm: "Confirm email",
    done: "Email confirmed. Sign in to set up your authenticator app.",
    signIn: "Sign in",
    resend: "Send a new link",
    email: "Email",
    sent: "If that account is waiting for confirmation, a new link is on its way."
}

export const getServerSideProps = guard("any")

export default function VerifyEmailPage() {
    const { value: token, ready: loaded } = useFragment("token")
    const [state, setState] = useState<"idle" | "pending" | "done">("idle")
    const [error, setError] = useState<unknown>(null)
    const [email, setEmail] = useState("")
    const [sent, setSent] = useState(false)

    async function confirm() {
        setState("pending")
        setError(null)
        try {
            await api.post("/api/auth/verify-email", { token })
            setState("done")
        } catch (caught) {
            setError(caught)
            setState("idle")
        }
    }

    async function resend(event: React.FormEvent) {
        event.preventDefault()
        await api.post("/api/auth/resend-verification", { email }).catch(() => undefined)
        setSent(true)
    }

    return (
        <AuthLayout title={t.title}>
            {state === "done" ? (
                <>
                    <Notice kind="success">{t.done}</Notice>
                    <Link className="button" href="/login">{t.signIn}</Link>
                </>
            ) : (
                <>
                    {loaded && !token && <Notice kind="warning">{t.missing}</Notice>}
                    {token && <p>{t.body}</p>}
                    <ErrorNotice error={error} />
                    {token && <Button pending={state === "pending"} onClick={() => void confirm()}>{t.confirm}</Button>}
                    <form className="stack" onSubmit={resend}>
                        <TextField label={t.email} name="email" type="email" autoComplete="email" value={email} onChange={setEmail} required />
                        <Button kind="secondary" type="submit">{t.resend}</Button>
                        {sent && <Notice kind="success">{t.sent}</Notice>}
                    </form>
                </>
            )}
        </AuthLayout>
    )
}
