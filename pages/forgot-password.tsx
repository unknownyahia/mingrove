import Link from "next/link"
import { useState } from "react"
import { AuthLayout } from "@/components/AuthLayout"
import { Button, ErrorNotice, Notice, TextField } from "@/components/ui"
import { api } from "@/lib/client/api"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Reset your password",
    body: "Enter your account email. If it can be reset, we'll send a link that works once for 30 minutes.",
    email: "Email",
    submit: "Send reset link",
    sent: "If an account uses that address, a reset link is on its way. Your authenticator app stays set up.",
    back: "Back to sign in"
}

export const getServerSideProps = guard("any")

export default function ForgotPasswordPage() {
    const [email, setEmail] = useState("")
    const [pending, setPending] = useState(false)
    const [sent, setSent] = useState(false)
    const [error, setError] = useState<unknown>(null)
    async function submit(event: React.FormEvent) {
        event.preventDefault()
        setPending(true)
        setError(null)
        try {
            await api.post("/api/auth/forgot-password", { email })
            setSent(true)
        } catch (caught) {
            setError(caught)
        } finally {
            setPending(false)
        }
    }
    return (
        <AuthLayout title={t.title} footer={<Link href="/login">{t.back}</Link>}>
            {sent ? <Notice kind="success">{t.sent}</Notice> : (
                <form className="stack" onSubmit={submit}>
                    <p className="secondary">{t.body}</p>
                    <TextField label={t.email} name="email" type="email" autoComplete="email" value={email} onChange={setEmail} required />
                    <ErrorNotice error={error} />
                    <Button type="submit" pending={pending}>{t.submit}</Button>
                </form>
            )}
        </AuthLayout>
    )
}
