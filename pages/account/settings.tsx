import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import Head from "next/head"
import { useState } from "react"
import { AccountNav } from "@/components/AccountNav"
import { AppShell, ThemePicker } from "@/components/AppShell"
import { ProfileForm } from "@/components/ProfileForm"
import { Avatar, Button, ErrorNotice, Spinner } from "@/components/ui"
import { api } from "@/lib/client/api"
import { useMember } from "@/lib/client/session"
import type { NotificationPreferences } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Settings",
    profile: "Profile",
    edit: "Edit profile",
    email: "Email",
    notifications: "Notifications",
    notificationsBody: "Choose what appears in your notification inbox.",
    likes: "Likes on your posts",
    comments: "Replies to your posts",
    follows: "New followers",
    pauseAll: "Pause all notifications",
    appearance: "Appearance"
}

export const getServerSideProps = guard("member")

function NotificationSettings() {
    const queryClient = useQueryClient()
    const prefs = useQuery({ queryKey: ["notification-preferences"], queryFn: ({ signal }) => api.get<NotificationPreferences>("/api/account/notification-preferences", signal) })
    const update = useMutation({
        mutationFn: (change: Partial<NotificationPreferences>) => api.patch<NotificationPreferences>("/api/account/notification-preferences", change),
        onSuccess: next => {
            queryClient.setQueryData(["notification-preferences"], next)
            void queryClient.invalidateQueries({ queryKey: ["notifications"] })
        }
    })
    if (prefs.isPending) return <Spinner />
    if (prefs.error) return <ErrorNotice error={prefs.error} onRetry={() => void prefs.refetch()} />
    const data = update.data ?? prefs.data
    const toggle = (key: keyof NotificationPreferences, label: string, disabled = false) => (
        <label className="checkbox" key={key}>
            <input type="checkbox" checked={data[key]} disabled={disabled || update.isPending} onChange={event => update.mutate({ [key]: event.target.checked })} />
            {label}
        </label>
    )
    return (
        <fieldset className="stack-tight">
            <legend className="visually-hidden">{t.notifications}</legend>
            {toggle("pauseAll", t.pauseAll)}
            {toggle("likes", t.likes, data.pauseAll)}
            {toggle("comments", t.comments, data.pauseAll)}
            {toggle("follows", t.follows, data.pauseAll)}
            <ErrorNotice error={update.error} />
        </fieldset>
    )
}

export default function SettingsPage() {
    const account = useMember()
    const [editing, setEditing] = useState(false)
    return (
        <AppShell title={t.title} rail={false}>
            <Head><title>{`${t.title} · Mingrove`}</title></Head>
            <h1>{t.title}</h1>
            <AccountNav />
            {account && (
                <section className="card stack" aria-labelledby="profile-title">
                    <h2 id="profile-title" className="section-title">{t.profile}</h2>
                    <div className="row">
                        <Avatar name={account.displayName} src={account.profile.avatar?.smallUrl} self />
                        <div className="grow stack-tight">
                            <strong dir="auto">{account.displayName}</strong>
                            <span className="handle">@{account.username}</span>
                        </div>
                        <Button kind="secondary" onClick={() => setEditing(true)}>{t.edit}</Button>
                    </div>
                    <div className="stack-tight"><span className="label">{t.email}</span><span>{account.email}</span></div>
                </section>
            )}
            <section className="card stack" aria-labelledby="notifications-title">
                <h2 id="notifications-title" className="section-title">{t.notifications}</h2>
                <p className="secondary">{t.notificationsBody}</p>
                <NotificationSettings />
            </section>
            <section className="card stack" aria-labelledby="appearance-title">
                <h2 id="appearance-title" className="section-title">{t.appearance}</h2>
                <ThemePicker />
            </section>
            {editing && account && <ProfileForm profile={account.profile} onClose={() => setEditing(false)} />}
        </AppShell>
    )
}
