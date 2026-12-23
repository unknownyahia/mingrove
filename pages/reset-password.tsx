import Link from "next/link"
import { useState } from "react"
import { AuthLayout } from "@/components/AuthLayout"
import { Button, ErrorNotice, fieldErrors, Notice, TextField } from "@/components/ui"
import { api } from "@/lib/client/api"
import { useFragment } from "@/lib/client/external"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Choose a new password",
    missing: "This page needs the link from your email.",
    password: "New password",
    hint: "At least 15 characters. Resetting signs you out everywhere; your authenticator app stays set up.",
    confirm: "Confirm new password",
    mismatch: "The passwords don't match.",
    submit: "Set password",
    done: "Your password was changed. Sign in with it and your authenticator code.",
    signIn: "Sign in",
    request: "Request a new link"
}

export const getServerSideProps = guard("any")

export default function ResetPasswordPage() {
    const { value: token, ready: loaded } = useFragment("token")
    const [password, setPassword] = useState("")
    const [confirm, setConfirm] = useState("")
    const [pending, setPending] = useState(false)
    const [done, setDone] = useState(false)
    const [error, setError] = useState<unknown>(null)
    async function submit(event: React.FormEvent) {
        event.preventDefault()
        if (password !== confirm) return
        setPending(true)
        setError(null)
        try {
            await api.post("/api/auth/reset-password", { token, newPassword: password })
            setDone(true)
        } catch (caught) {
            setError(caught)
        } finally {
            setPending(false)
        }
    }
    if (done) return <AuthLayout title={t.title}><Notice kind="success">{t.done}</Notice><Link className="button" href="/login">{t.signIn}</Link></AuthLayout>
    return (
        <AuthLayout title={t.title} footer={<Link href="/forgot-password">{t.request}</Link>}>
            {loaded && !token ? <Notice kind="warning">{t.missing}</Notice> : (
                <form className="stack" onSubmit={submit}>
                    <TextField label={t.password} name="newPassword" type="password" autoComplete="new-password" value={password} onChange={setPassword} hint={t.hint} error={fieldErrors(error).newPassword} required />
                    <TextField label={t.confirm} name="confirm" type="password" autoComplete="new-password" value={confirm} onChange={setConfirm} error={confirm && confirm !== password ? t.mismatch : undefined} required />
                    <ErrorNotice error={error} />
                    <Button type="submit" pending={pending}>{t.submit}</Button>
                </form>
            )}
        </AuthLayout>
    )
}
