import Link from "next/link"
import { useState } from "react"
import { AuthLayout } from "@/components/AuthLayout"
import { Button, ErrorNotice, Notice, TextField } from "@/components/ui"
import { api, ApiError } from "@/lib/client/api"
import { useFragment } from "@/lib/client/external"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Recover your account",
    body: "Enter your password to remove your lost authenticator app. You'll set up a new one the next time you sign in, and every device is signed out.",
    missing: "This page needs the recovery link from your email.",
    password: "Password",
    submit: "Remove authenticator",
    done: "Your old authenticator app was removed. Sign in to set up a new one.",
    signIn: "Sign in",
    early: (when: string) => `This link starts working on ${when}. Come back then.`
}

export const getServerSideProps = guard("any")

export default function RecoverFactorPage() {
    const { value: token, ready: loaded } = useFragment("token")
    const [password, setPassword] = useState("")
    const [pending, setPending] = useState(false)
    const [done, setDone] = useState(false)
    const [error, setError] = useState<unknown>(null)
    async function submit(event: React.FormEvent) {
        event.preventDefault()
        setPending(true)
        setError(null)
        try {
            await api.post("/api/auth/recover-factor", { token, password })
            setDone(true)
        } catch (caught) {
            setError(caught)
        } finally {
            setPending(false)
            setPassword("")
        }
    }
    const early = error instanceof ApiError && error.code === "CONFLICT" ? error.serverMessage?.match(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/)?.[0] : undefined
    if (done) return <AuthLayout title={t.title}><Notice kind="success">{t.done}</Notice><Link className="button" href="/login">{t.signIn}</Link></AuthLayout>
    return (
        <AuthLayout title={t.title}>
            {loaded && !token ? <Notice kind="warning">{t.missing}</Notice> : (
                <form className="stack" onSubmit={submit}>
                    <p className="secondary">{t.body}</p>
                    <TextField label={t.password} name="password" type="password" autoComplete="current-password" value={password} onChange={setPassword} required />
                    {early ? <Notice kind="warning">{t.early(new Date(early).toLocaleString())}</Notice> : <ErrorNotice error={error} />}
                    <Button type="submit" pending={pending}>{t.submit}</Button>
                </form>
            )}
        </AuthLayout>
    )
}
