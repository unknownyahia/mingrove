import Link from "next/link"
import { useState } from "react"
import { AuthLayout } from "@/components/AuthLayout"
import { Button, ErrorNotice, fieldErrors, Notice, TextField } from "@/components/ui"
import { api } from "@/lib/client/api"
import { useFragment } from "@/lib/client/external"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Create your account",
    invite: "You're joining with an invitation.",
    handle: "Handle",
    handleHint: "3–30 lowercase letters, digits or underscores. Others see it as @handle.",
    displayName: "Display name (optional)",
    email: "Email",
    password: "Password",
    passwordHint: "At least 15 characters. A short sentence works well. Avoid your name or handle.",
    confirm: "Confirm password",
    mismatch: "The passwords don't match.",
    submit: "Create account",
    done: "Check your email",
    doneBody: "If the address can be used, we've sent a link to confirm it. The link works once and expires in 24 hours.",
    haveAccount: "Already have an account? Sign in"
}

export const getServerSideProps = guard("guest")

export default function RegisterPage() {
    const [form, setForm] = useState({ username: "", displayName: "", email: "", password: "", confirm: "" })
    const { value: invite } = useFragment("invite")
    const [pending, setPending] = useState(false)
    const [error, setError] = useState<unknown>(null)
    const [done, setDone] = useState(false)
    const set = (key: keyof typeof form) => (value: string) => setForm(current => ({ ...current, [key]: value }))
    const errors = fieldErrors(error)

    async function submit(event: React.FormEvent) {
        event.preventDefault()
        if (form.password !== form.confirm) return
        setPending(true)
        setError(null)
        try {
            await api.post("/api/auth/register", {
                username: form.username.trim().toLowerCase(), email: form.email, password: form.password,
                ...(form.displayName.trim() ? { displayName: form.displayName } : {}), ...(invite ? { inviteToken: invite } : {})
            })
            setDone(true)
        } catch (caught) {
            setError(caught)
        } finally {
            setPending(false)
        }
    }

    if (done) {
        return <AuthLayout title={t.done} footer={<Link href="/login">{t.haveAccount}</Link>}><p>{t.doneBody}</p></AuthLayout>
    }
    return (
        <AuthLayout title={t.title} footer={<Link href="/login">{t.haveAccount}</Link>}>
            {invite && <Notice kind="success">{t.invite}</Notice>}
            <form className="stack" onSubmit={submit} noValidate>
                <TextField label={t.handle} name="username" autoComplete="username" value={form.username} onChange={set("username")} hint={t.handleHint} error={errors.username} required maxLength={30} />
                <TextField label={t.displayName} name="displayName" autoComplete="name" value={form.displayName} onChange={set("displayName")} error={errors.displayName} maxLength={60} />
                <TextField label={t.email} name="email" type="email" autoComplete="email" value={form.email} onChange={set("email")} error={errors.email} required />
                <TextField label={t.password} name="password" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} hint={t.passwordHint} error={errors.password} required />
                <TextField label={t.confirm} name="confirm" type="password" autoComplete="new-password" value={form.confirm} onChange={set("confirm")} error={form.confirm && form.confirm !== form.password ? t.mismatch : undefined} required />
                <ErrorNotice error={error} />
                <Button type="submit" pending={pending}>{t.submit}</Button>
            </form>
        </AuthLayout>
    )
}
