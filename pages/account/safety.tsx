import { useMutation, useQueryClient } from "@tanstack/react-query"
import Head from "next/head"
import { AccountNav } from "@/components/AccountNav"
import { AppShell } from "@/components/AppShell"
import { Button, EmptyState, ErrorNotice, LoadMore, Spinner, Time } from "@/components/ui"
import { api } from "@/lib/client/api"
import { usePagedList } from "@/lib/client/hooks"
import type { SafetyListItem } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Blocked and muted",
    blocked: "Blocked members",
    blockedBody: "You and blocked members can't see each other's profiles or posts, or interact.",
    muted: "Muted members",
    mutedBody: "Muted members' posts don't appear in your feeds. They can still see and reply to yours.",
    unblock: "Unblock",
    unmute: "Unmute",
    noBlocked: "You haven't blocked anyone",
    noMuted: "You haven't muted anyone",
    unavailable: "Account no longer available"
}

export const getServerSideProps = guard("member")

function SafetyList({ kind }: { kind: "blocks" | "mutes" }) {
    const queryClient = useQueryClient()
    const list = usePagedList<SafetyListItem>(["safety", kind], `/api/${kind}?limit=20`)
    const undo = useMutation({
        mutationFn: (targetId: number) => api.delete(`/api/${kind}?targetId=${targetId}`),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["safety", kind] })
            void queryClient.invalidateQueries({ queryKey: ["posts"] })
        }
    })
    if (list.isPending) return <Spinner />
    if (list.error) return <ErrorNotice error={list.error} onRetry={() => void list.refetch()} />
    if (!list.items.length) return <EmptyState title={kind === "blocks" ? t.noBlocked : t.noMuted} />
    return (
        <>
            <ul className="card-flat card-list">
                {list.items.map(item => (
                    <li key={item.id} className="person">
                        <div className="grow stack-tight">
                            {item.username ? <strong dir="auto">{item.displayName} <span className="handle">@{item.username}</span></strong> : <strong>{t.unavailable}</strong>}
                            <span className="small secondary">Since <Time iso={item.createdAt} /></span>
                        </div>
                        <Button kind="secondary" className="small-button" pending={undo.isPending && undo.variables === item.id} onClick={() => undo.mutate(item.id)}>
                            {kind === "blocks" ? t.unblock : t.unmute}{item.username ? <span className="visually-hidden"> @{item.username}</span> : null}
                        </Button>
                    </li>
                ))}
            </ul>
            <ErrorNotice error={undo.error} />
            <LoadMore hasMore={Boolean(list.hasNextPage)} pending={list.isFetchingNextPage} onLoad={() => void list.fetchNextPage()} />
        </>
    )
}

export default function SafetyPage() {
    return (
        <AppShell title={t.title} rail={false}>
            <Head><title>{`${t.title} · Mingrove`}</title></Head>
            <h1>Settings</h1>
            <AccountNav />
            <section className="card stack" aria-labelledby="blocked-title">
                <h2 id="blocked-title" className="section-title">{t.blocked}</h2>
                <p className="secondary">{t.blockedBody}</p>
                <SafetyList kind="blocks" />
            </section>
            <section className="card stack" aria-labelledby="muted-title">
                <h2 id="muted-title" className="section-title">{t.muted}</h2>
                <p className="secondary">{t.mutedBody}</p>
                <SafetyList kind="mutes" />
            </section>
        </AppShell>
    )
}
