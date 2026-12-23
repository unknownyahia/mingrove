import { Eye, EyeOff } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/router"
import { useState } from "react"
import { AuthLayout } from "@/components/AuthLayout"
import { Button, ErrorNotice, Notice, TextField } from "@/components/ui"
import { api } from "@/lib/client/api"
import { routeForView } from "@/lib/client/routes"
import { useSession } from "@/lib/client/session"
import type { AuthView } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Sign in",
    heading: "Welcome back",
    lede: "Sign in to continue to Mingrove.",
    email: "Email",
    password: "Password",
    show: "Show password",
    hide: "Hide password",
    submit: "Sign in",
    forgot: "Forgot your password?",
    newHere: "New here?",
    register: "Create an account"
}

export const getServerSideProps = guard("guest")

export default function LoginPage() {
    const router = useRouter()
    const { setView } = useSession()
    const [email, setEmail] = useState("")
    const [password, setPassword] = useState("")
    const [visible, setVisible] = useState(false)
    const [pending, setPending] = useState(false)
    const [error, setError] = useState<unknown>(null)

    async function submit(event: React.FormEvent) {
        event.preventDefault()
        setPending(true)
        setError(null)
        try {
            const view = await api.post<AuthView>("/api/auth/login", { email, password })
            setView(view)
            await router.push(routeForView(view, typeof router.query.next === "string" ? router.query.next : null))
        } catch (caught) {
            setError(caught)
            setPassword("")
        } finally {
            setPending(false)
        }
    }

    return (
        <AuthLayout title={t.title} heading={t.heading} lede={t.lede}
            footer={<><span className="secondary">{t.newHere} <Link href="/register">{t.register}</Link></span><Link href="/forgot-password">{t.forgot}</Link></>}>
            {typeof router.query.deleted === "string" && <Notice kind="info">Your account is scheduled for deletion on {new Date(router.query.deleted).toLocaleString()}. Sign in before then to cancel.</Notice>}
            {router.query.deactivated === "1" && <Notice kind="info">Your account is deactivated. Sign in at any time to reactivate it.</Notice>}
            <form className="stack" onSubmit={submit} noValidate>
                <TextField label={t.email} name="email" type="email" autoComplete="username" value={email} onChange={setEmail} required autoFocus />
                <div className="password-field">
                    <TextField label={t.password} name="password" type={visible ? "text" : "password"} autoComplete="current-password" value={password} onChange={setPassword} required />
                    <Button kind="ghost" className="small-button reveal" aria-pressed={visible} aria-label={visible ? t.hide : t.show} onClick={() => setVisible(value => !value)}>
                        {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}{visible ? "Hide" : "Show"}
                    </Button>
                </div>
                <ErrorNotice error={error} />
                <Button type="submit" pending={pending}>{t.submit}</Button>
            </form>
        </AuthLayout>
    )
}
