import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Bell, CheckCheck, Heart, MessageCircle, UserPlus } from "lucide-react"
import Head from "next/head"
import Link from "next/link"
import { useRouter } from "next/router"
import { AppShell } from "@/components/AppShell"
import { Avatar, Button, EmptyState, ErrorNotice, LoadMore, Spinner, Time } from "@/components/ui"
import { api, request, withCursor } from "@/lib/client/api"
import type { NotificationDto } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Notifications",
    all: "All",
    unread: "Unread",
    markAll: "Mark all as read",
    empty: "You're all caught up",
    emptyBody: "Likes, replies and new followers appear here.",
    settings: "Notification settings"
}

const TEXT: Record<NotificationDto["kind"], string> = { LIKE: "liked your post", COMMENT: "replied to your post", FOLLOW: "started following you" }
const ICON = { LIKE: Heart, COMMENT: MessageCircle, FOLLOW: UserPlus }

export const getServerSideProps = guard("member")

export default function NotificationsPage() {
    const router = useRouter()
    const queryClient = useQueryClient()
    const filter = router.query.filter === "unread" ? "unread" : "all"
    const list = useInfiniteQuery({
        queryKey: ["notifications", "list", filter],
        initialPageParam: null as string | null,
        queryFn: async ({ pageParam, signal }) => {
            const result = await request<{ items: NotificationDto[]; unreadCount: number }>("GET", withCursor(`/api/notifications?filter=${filter}&limit=30`, pageParam), { signal })
            return { ...result.data, nextCursor: result.nextCursor }
        },
        getNextPageParam: last => last.nextCursor ?? undefined
    })
    const items = list.data?.pages.flatMap(page => page.items) ?? []
    const unread = list.data?.pages[0]?.unreadCount ?? 0
    const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["notifications"] })
    const markOne = useMutation({ mutationFn: (id: string) => api.patch(`/api/notifications/${id}/read`, {}), onSuccess: invalidate })
    const markAll = useMutation({ mutationFn: () => api.post("/api/notifications/read-all", {}), onSuccess: invalidate })
    function open(item: NotificationDto) {
        if (!item.readAt) markOne.mutate(item.id)
        void router.push(item.kind === "FOLLOW" || !item.postId ? `/profile/${item.actor.id}` : `/post/${item.postId}${item.kind === "COMMENT" ? "#replies" : ""}`)
    }
    return (
        <AppShell title={t.title}>
            <Head><title>{`${unread ? `(${unread}) ` : ""}${t.title} · Mingrove`}</title></Head>
            <div className="page-header">
                <h1>{t.title}</h1>
                <Button kind="secondary" className="small-button" pending={markAll.isPending} disabled={!unread} onClick={() => markAll.mutate()}><CheckCheck aria-hidden />{t.markAll}</Button>
            </div>
            <div className="row-between">
                <nav className="tabs segmented" aria-label="Filter">
                    <Link className="tab" href="/notifications" aria-current={filter === "all" ? "page" : undefined}>{t.all}</Link>
                    <Link className="tab" href="/notifications?filter=unread" aria-current={filter === "unread" ? "page" : undefined}>{t.unread}{unread ? ` (${unread})` : ""}</Link>
                </nav>
                <Link className="small" href="/account/settings">{t.settings}</Link>
            </div>
            {list.isPending && <Spinner />}
            <ErrorNotice error={list.error ?? markAll.error} onRetry={list.error ? () => void list.refetch() : undefined} />
            {!list.isPending && !list.error && items.length === 0 && <div className="card-flat"><EmptyState icon={<Bell aria-hidden />} title={t.empty}><p>{t.emptyBody}</p></EmptyState></div>}
            {items.length > 0 && (
                <ul className="card-flat card-list" aria-label={t.title}>
                    {items.map(item => {
                        const Icon = ICON[item.kind]
                        return (
                            <li key={item.id}>
                                <button type="button" className={`notification ${item.readAt ? "" : "unread"}`} onClick={() => open(item)}>
                                    <Icon aria-hidden className={`notification-icon ${item.kind.toLowerCase()}`} />
                                    <Avatar name={item.actor.displayName} src={item.actor.avatar?.smallUrl} size="small" />
                                    <span className="grow">
                                        <strong dir="auto">{item.actor.displayName}</strong> {TEXT[item.kind]}
                                        <span className="small secondary"> · <Time iso={item.occurredAt} /></span>
                                        {!item.readAt && <span className="visually-hidden"> (unread)</span>}
                                    </span>
                                    {!item.readAt && <span className="unread-dot" aria-hidden />}
                                </button>
                            </li>
                        )
                    })}
                </ul>
            )}
            <LoadMore hasMore={Boolean(list.hasNextPage)} pending={list.isFetchingNextPage} onLoad={() => void list.fetchNextPage()} />
        </AppShell>
    )
}
