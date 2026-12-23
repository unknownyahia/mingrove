import { useRouter } from "next/router"
import { useMutation } from "@tanstack/react-query"
import { Check, Copy, KeyRound } from "lucide-react"
import Link from "next/link"
import { Fragment, useEffect, useRef, useState } from "react"
import { AuthLayout } from "@/components/AuthLayout"
import { RecoveryCodes } from "@/components/RecoveryCodes"
import { Button, ErrorNotice, Notice, Spinner, TextField, useToast } from "@/components/ui"
import { api } from "@/lib/client/api"
import { routeForView } from "@/lib/client/routes"
import { useSession } from "@/lib/client/session"
import type { AuthView } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Set up your authenticator app",
    replace: "Replace your authenticator app",
    intro: "Every time you sign in, Mingrove asks for a code from an authenticator app on your phone. Setting it up takes about a minute.",
    replaceIntro: "Scan the new code with the app you want to use from now on. Your current app keeps working until you confirm.",
    manual: "Can't scan it? Enter this setup key instead",
    copyKey: "Copy setup key",
    copied: "Setup key copied.",
    codesTitle: "Save your recovery codes",
    codesIntro: "Each code signs you in once if you lose your phone. They won't be shown again.",
    next: "Next you'll get eight recovery codes. Keep them somewhere safe: each one signs you in once if you lose your phone.",
    code: "Six-digit code",
    confirm: "Confirm",
    expired: "This setup expired. Start again.",
    restart: "Start again",
    replaced: "Your new authenticator app is active, and the old one and its recovery codes no longer work."
}

export const getServerSideProps = guard("any", async view => {
    if (view.state === "MEMBER") return {}
    if (view.state === "CHALLENGE" && view.next === "ENROLL_MFA") return {}
    return { notFound: true }
})

const STEPS = ["Password", "Authenticator", "Recovery codes"]

// Where this page sits in first-time setup (shown only during sign-in).
function Progress({ step }: { step: 2 | 3 }) {
    return (
        <ol className="steps" aria-label="Setup progress">
            {STEPS.map((label, index) => {
                const n = index + 1
                const done = n < step
                return (
                    <Fragment key={label}>
                        {index > 0 && <li aria-hidden className={`bar ${n <= step ? "done" : ""}`} />}
                        <li className={done ? "done" : undefined} aria-current={n === step ? "step" : undefined}>
                            <span className="mark" aria-hidden>{done ? <Check /> : n}</span>
                            {label}{done && <span className="visually-hidden"> (done)</span>}
                        </li>
                    </Fragment>
                )
            })}
        </ol>
    )
}

interface Enrollment {
    enrollmentId: string
    provisioningUri: string
    expiresAt: string
}

export default function MfaEnrollPage() {
    const router = useRouter()
    const toast = useToast()
    const { view, setView, requireFresh } = useSession()
    const member = view.state === "MEMBER"
    const [code, setCode] = useState("")
    const [pending, setPending] = useState(false)
    const [error, setError] = useState<unknown>(null)
    const [result, setResult] = useState<{ auth: AuthView; recoveryCodes: string[] } | null>(null)
    // Starting enrollment creates a pending secret on the server, so it runs
    // once per visit (a ref guards against the development double effect).
    const begin = useMutation({
        mutationFn: async () => {
            const started = await requireFresh(() => api.post<Enrollment>("/api/auth/mfa/enroll", {}))
            const QRCode = (await import("qrcode")).default
            const qr = await QRCode.toDataURL(started.provisioningUri, { margin: 1, width: 196, errorCorrectionLevel: "M" })
            return { ...started, qr }
        }
    })
    const started = useRef(false)
    useEffect(() => {
        if (started.current) return
        started.current = true
        begin.mutate()
    }, [begin])
    const enrollment = begin.data ?? null
    const qr = enrollment?.qr ?? null

    async function confirm(event: React.FormEvent) {
        event.preventDefault()
        if (!enrollment) return
        setPending(true)
        setError(null)
        try {
            const confirmed = await api.post<{ auth: AuthView; recoveryCodes: string[] }>("/api/auth/mfa/confirm", { enrollmentId: enrollment.enrollmentId, code })
            setResult(confirmed)
        } catch (caught) {
            setError(caught)
            setCode("")
        } finally {
            setPending(false)
        }
    }

    const secret = enrollment ? new URL(enrollment.provisioningUri).searchParams.get("secret") : null
    if (result) {
        return (
            <AuthLayout title={t.codesTitle} wide>
                <div className="auth-intro">
                    {!member && <Progress step={3} />}
                    <h1>{t.codesTitle}</h1>
                    <p>{t.codesIntro}</p>
                </div>
                {member && <Notice kind="success">{t.replaced}</Notice>}
                <div className="codes-card">
                    <RecoveryCodes codes={result.recoveryCodes} onContinue={() => {
                        setView(result.auth)
                        void router.push(member ? "/account/security" : routeForView(result.auth))
                    }} />
                </div>
            </AuthLayout>
        )
    }
    const title = member ? t.replace : t.title
    return (
        <AuthLayout title={title} wide headerEnd={member ? <Link className="small" href="/account/security">Cancel and keep your current app</Link> : undefined}>
            <div className="auth-intro">
                {!member && <Progress step={2} />}
                <h1>{title}</h1>
                <p>{member ? t.replaceIntro : t.intro}</p>
            </div>
            {begin.isPending && <Spinner />}
            {enrollment && (
                <section className="setup-card" aria-label="Scan and confirm">
                    <div className="qr-panel">
                        {qr && <img className="qr" src={qr} alt="QR code for your authenticator app" width={196} height={196} />}
                        {secret && (
                            <div className="stack-tight">
                                <span className="muted">{t.manual}</span>
                                {/* Groups of four for reading; copying or reading the text gives the key without spaces. */}
                                <code className="secret">{secret.match(/.{1,4}/g)?.map((group, index) => <span key={index}>{group}</span>)}</code>
                                <div><Button kind="secondary" className="small-button" onClick={() => void navigator.clipboard?.writeText(secret).then(() => toast("success", t.copied))}><Copy aria-hidden />{t.copyKey}</Button></div>
                            </div>
                        )}
                    </div>
                    <div className="setup-steps">
                        <ol>
                            <li><span aria-hidden>1</span><div><strong>Open your authenticator app</strong><span className="secondary">Google Authenticator, 1Password, Aegis or any app with time-based codes.</span></div></li>
                            <li><span aria-hidden>2</span><div><strong>Scan the QR code</strong><span className="secondary">Or type the setup key. The account appears as Mingrove.</span></div></li>
                            <li><span aria-hidden>3</span><div><strong>Enter the code it shows</strong><span className="secondary">Codes change every 30 seconds.</span></div></li>
                        </ol>
                        <form className="stack" onSubmit={confirm}>
                            <TextField label={t.code} name="code" inputMode="numeric" autoComplete="one-time-code" className="code-input" value={code} onChange={value => setCode(value.replace(/\D/g, "").slice(0, 6))} required />
                            <ErrorNotice error={error} />
                            <Button type="submit" className="large" pending={pending} disabled={code.length !== 6}>{t.confirm}</Button>
                        </form>
                    </div>
                </section>
            )}
            {!member && enrollment && <p className="setup-note"><KeyRound aria-hidden /><span>{t.next}</span></p>}
            {begin.error ? (
                <div className="stack">
                    <ErrorNotice error={begin.error} />
                    <div><Button kind="secondary" onClick={() => begin.mutate()}>{t.restart}</Button></div>
                </div>
            ) : null}
        </AuthLayout>
    )
}
