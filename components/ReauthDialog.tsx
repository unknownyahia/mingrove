import { useState } from "react"
import type { AuthView } from "@/lib/server/auth/view"
import { api } from "@/lib/client/api"
import { Button, Dialog, ErrorNotice, fieldErrors, TextField } from "./ui"

// Fresh authentication (D-05): password, then the current authenticator code
// against the linked REAUTH challenge, which rotates the session.
export function ReauthDialog({ onDone, onCancel }: { onDone: (view: AuthView) => void; onCancel: () => void }) {
    const [step, setStep] = useState<"password" | "code">("password")
    const [password, setPassword] = useState("")
    const [code, setCode] = useState("")
    const [challengeCsrf, setChallengeCsrf] = useState<string | null>(null)
    const [pending, setPending] = useState(false)
    const [error, setError] = useState<unknown>(null)

    async function submitPassword(event: React.FormEvent) {
        event.preventDefault()
        setPending(true)
        setError(null)
        try {
            const view = await api.post<AuthView>("/api/auth/reauth", { currentPassword: password })
            if (view.state === "MEMBER" && view.pendingReauth) {
                setChallengeCsrf(view.pendingReauth.csrfToken)
                setStep("code")
            }
        } catch (caught) {
            setError(caught)
        } finally {
            setPending(false)
            setPassword("")
        }
    }

    async function submitCode(event: React.FormEvent) {
        event.preventDefault()
        setPending(true)
        setError(null)
        try {
            const view = await api.post<AuthView>("/api/auth/mfa/challenge", { code }, { csrf: challengeCsrf })
            onDone(view)
        } catch (caught) {
            setError(caught)
            setCode("")
        } finally {
            setPending(false)
        }
    }

    return (
        <Dialog title="Confirm it's you" onClose={onCancel}>
            {step === "password" ? (
                <form className="stack" onSubmit={submitPassword}>
                    <p className="secondary">This action needs a recent sign-in. Enter your password, then a code from your authenticator app.</p>
                    <TextField label="Password" name="currentPassword" type="password" autoComplete="current-password" value={password} onChange={setPassword} error={fieldErrors(error).currentPassword} required autoFocus />
                    <ErrorNotice error={error} />
                    <div className="dialog-actions">
                        <Button kind="secondary" onClick={onCancel}>Cancel</Button>
                        <Button type="submit" pending={pending}>Continue</Button>
                    </div>
                </form>
            ) : (
                <form className="stack" onSubmit={submitCode}>
                    <TextField label="Authenticator code" name="code" inputMode="numeric" autoComplete="one-time-code" className="code-input" value={code} onChange={value => setCode(value.replace(/\D/g, "").slice(0, 6))} required autoFocus />
                    <ErrorNotice error={error} />
                    <div className="dialog-actions">
                        <Button kind="secondary" onClick={onCancel}>Cancel</Button>
                        <Button type="submit" pending={pending} disabled={code.length !== 6}>Confirm</Button>
                    </div>
                </form>
            )}
        </Dialog>
    )
}
