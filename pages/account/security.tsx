import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { KeyRound, LaptopMinimal, LogOut, MonitorSmartphone, Smartphone } from "lucide-react"
import Head from "next/head"
import Link from "next/link"
import { useState } from "react"
import { AccountNav } from "@/components/AccountNav"
import { AppShell } from "@/components/AppShell"
import { Button, ConfirmDialog, ErrorNotice, fieldErrors, Spinner, TextField, Time, useToast } from "@/components/ui"
import { api } from "@/lib/client/api"
import { useMember, useSession } from "@/lib/client/session"
import type { AuthView, SessionDto } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Security",
    password: "Password",
    current: "Current password",
    next: "New password",
    nextHint: "At least 15 characters. Changing it signs out your other devices.",
    confirm: "Confirm new password",
    mismatch: "The passwords don't match.",
    change: "Change password",
    changed: "Password changed. Your other devices were signed out.",
    passwordBody: "New passwords need 15 characters or more and are checked against known breached passwords.",
    authenticator: "Two-step verification",
    authenticatorBody: "Every sign-in asks for a code from your authenticator app. Replacing it creates new recovery codes.",
    on: "On",
    off: "Not set up",
    replace: "Replace authenticator app",
    sessions: "Where you're signed in",
    memberLimits: "You stay signed in on a device for up to 30 days, or 7 days without activity.",
    staffLimits: "Staff accounts are signed out after 30 minutes without activity, and after 8 hours at most.",
    current_: "This device",
    lastSeen: "Last active",
    revoke: "Sign out",
    revokeAll: "Sign out everywhere",
    revokeAllBody: "Every device, including this one, is signed out. You'll need your password and an authenticator code to sign in again."
}

export const getServerSideProps = guard("member")

function ChangePassword() {
    const { requireFresh, setView } = useSession()
    const account = useMember()
    const toast = useToast()
    const [current, setCurrent] = useState("")
    const [next, setNext] = useState("")
    const [confirm, setConfirm] = useState("")
    const mutation = useMutation({
        mutationFn: () => requireFresh(() => api.post<AuthView>("/api/auth/change-password", { currentPassword: current, newPassword: next })),
        onSuccess: view => {
            setView(view)
            setCurrent("")
            setNext("")
            setConfirm("")
            toast("success", t.changed)
        }
    })
    const errors = fieldErrors(mutation.error)
    return (
        <form className="stack" onSubmit={event => { event.preventDefault(); if (next === confirm) mutation.mutate() }}>
            <input type="text" name="username" autoComplete="username" value={account?.email ?? ""} readOnly hidden />
            <TextField label={t.current} name="currentPassword" type="password" autoComplete="current-password" value={current} onChange={setCurrent} error={errors.currentPassword} required />
            <TextField label={t.next} name="newPassword" type="password" autoComplete="new-password" value={next} onChange={setNext} hint={t.nextHint} error={errors.newPassword} required />
            <TextField label={t.confirm} name="confirm" type="password" autoComplete="new-password" value={confirm} onChange={setConfirm} error={confirm && confirm !== next ? t.mismatch : undefined} required />
            <ErrorNotice error={mutation.error} />
            <div className="row"><Button type="submit" pending={mutation.isPending} disabled={!current || !next || next !== confirm}>{t.change}</Button></div>
        </form>
    )
}

function Sessions() {
    const queryClient = useQueryClient()
    const { requireFresh, leave } = useSession()
    const [confirmAll, setConfirmAll] = useState(false)
    const sessions = useQuery({ queryKey: ["sessions"], queryFn: ({ signal }) => api.get<{ items: SessionDto[] }>("/api/auth/sessions", signal) })
    const revoke = useMutation({
        mutationFn: (id: string) => requireFresh(() => api.delete(`/api/auth/sessions/${id}`)),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["sessions"] })
    })
    const revokeAll = useMutation({
        mutationFn: () => requireFresh(() => api.post("/api/auth/logout-all", {})),
        onSuccess: () => void leave("/login")
    })
    if (sessions.isPending) return <div className="setting-body"><Spinner /></div>
    if (sessions.error) return <div className="setting-body"><ErrorNotice error={sessions.error} onRetry={() => void sessions.refetch()} /></div>
    return (
        <>
            <ul className="session-list" aria-label={t.sessions}>
                {sessions.data.items.map(session => (
                    <li key={session.id}>
                        <span className="icon-tile small neutral"><LaptopMinimal aria-hidden /></span>
                        <div className="grow stack-tight">
                            <span className="row"><strong>{session.deviceLabel ?? "Unknown device"}</strong>{session.isCurrent && <span className="status-pill">{t.current_}</span>}</span>
                            <span className="small secondary">{t.lastSeen} <Time iso={session.lastSeenAt} /></span>
                        </div>
                        {!session.isCurrent && (
                            <Button kind="secondary" className="small-button" pending={revoke.isPending && revoke.variables === session.id} onClick={() => revoke.mutate(session.id)}>{t.revoke}</Button>
                        )}
                    </li>
                ))}
            </ul>
            {revoke.error ? <div className="setting-body"><ErrorNotice error={revoke.error} /></div> : null}
            <div className="setting-foot">
                <span className="small secondary">Lost a device? Sign out everywhere and sign in again here.</span>
                <Button kind="danger-outline" className="small-button" onClick={() => setConfirmAll(true)}><LogOut aria-hidden />{t.revokeAll}</Button>
            </div>
            {confirmAll && <ConfirmDialog title={`${t.revokeAll}?`} body={t.revokeAllBody} confirmLabel={t.revokeAll} danger pending={revokeAll.isPending} error={revokeAll.error} onConfirm={() => revokeAll.mutate()} onCancel={() => setConfirmAll(false)} />}
        </>
    )
}

export default function SecurityPage() {
    const account = useMember()
    const staff = account?.role === "MODERATOR" || account?.role === "ADMIN"
    return (
        <AppShell title={t.title} rail={false}>
            <Head><title>{`${t.title} · Mingrove`}</title></Head>
            <h1>Settings</h1>
            <AccountNav />
            <section className="setting-card" aria-labelledby="authenticator-title">
                <div className="setting-head">
                    <span className="icon-tile"><Smartphone aria-hidden /></span>
                    <div className="stack-tight">
                        <div className="row">
                            <h2 id="authenticator-title">{t.authenticator}</h2>
                            <span className={`status-pill ${account?.mfaEnrolled ? "" : "off"}`}>{account?.mfaEnrolled ? t.on : t.off}</span>
                        </div>
                        <p className="secondary">{t.authenticatorBody}</p>
                    </div>
                    <Link className="button secondary-button" href="/auth/mfa"><KeyRound aria-hidden />{t.replace}</Link>
                </div>
            </section>
            <section className="setting-card" aria-labelledby="password-title">
                <div className="setting-head">
                    <span className="icon-tile neutral"><KeyRound aria-hidden /></span>
                    <div className="stack-tight">
                        <h2 id="password-title">{t.password}</h2>
                        <p className="secondary">{t.passwordBody}</p>
                    </div>
                </div>
                <div className="setting-body inset"><ChangePassword /></div>
            </section>
            <section className="setting-card" aria-labelledby="sessions-title">
                <div className="setting-head">
                    <span className="icon-tile neutral"><MonitorSmartphone aria-hidden /></span>
                    <div className="stack-tight">
                        <h2 id="sessions-title">{t.sessions}</h2>
                        <p className="secondary">{staff ? t.staffLimits : t.memberLimits}</p>
                    </div>
                </div>
                <Sessions />
            </section>
        </AppShell>
    )
}
