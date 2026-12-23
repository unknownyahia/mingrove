import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Ban, BarChart3, CalendarDays, Ellipsis, Flag, Pencil, VolumeX, Volume2 } from "lucide-react"
import Head from "next/head"
import Link from "next/link"
import { useRouter } from "next/router"
import { useState } from "react"
import { AppShell } from "@/components/AppShell"
import { FollowButton, PersonLink } from "@/components/People"
import { NoPosts, PostList } from "@/components/PostList"
import { ReportDialog } from "@/components/Posts"
import { ProfileForm } from "@/components/ProfileForm"
import { Avatar, Button, ConfirmDialog, EmptyState, ErrorNotice, LoadMore, Menu, MenuItem, Spinner, useToast } from "@/components/ui"
import { api, ApiError } from "@/lib/client/api"
import { usePagedList } from "@/lib/client/hooks"
import type { MemberProfile, MemberSummary, OwnProfile } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    posts: "Posts",
    followers: "Followers",
    following: "Following",
    edit: "Edit profile",
    activity: "Your activity",
    joined: (date: string) => `Joined ${new Date(date).toLocaleDateString(undefined, { month: "long", year: "numeric" })}`,
    notFound: "This profile isn't available",
    notFoundBody: "It may have been removed, or it isn't visible to you.",
    noPosts: "No posts yet",
    noPeople: "No one here yet",
    muted: "You muted this member. Their posts don't appear in your feeds."
}

export const getServerSideProps = guard<{ id: number }>("member", async (_view, ctx) => {
    const id = Number(ctx.params?.id)
    if (!Number.isSafeInteger(id) || id < 1) return { notFound: true }
    return { id }
})

function PeopleList({ id, relation }: { id: number; relation: "followers" | "following" }) {
    const list = usePagedList<MemberSummary>(["profile", id, relation], `/api/users/${id}/${relation}?limit=20`)
    if (list.isPending) return <Spinner />
    if (list.error) return <ErrorNotice error={list.error} onRetry={() => void list.refetch()} />
    if (!list.items.length) return <div className="card-flat"><EmptyState title={t.noPeople} /></div>
    return (
        <>
            <section className="card-flat card-list">
                {list.items.map(person => (
                    <div className="person" key={person.id}>
                        <Avatar name={person.displayName} src={person.avatar?.smallUrl} />
                        <PersonLink person={person} />
                    </div>
                ))}
            </section>
            <LoadMore hasMore={Boolean(list.hasNextPage)} pending={list.isFetchingNextPage} onLoad={() => void list.fetchNextPage()} />
        </>
    )
}

export default function ProfilePage({ id }: { id: number }) {
    const router = useRouter()
    const toast = useToast()
    const queryClient = useQueryClient()
    const tab = router.query.tab === "followers" || router.query.tab === "following" ? router.query.tab : "posts"
    const [dialog, setDialog] = useState<null | "edit" | "report" | "block">(null)
    const profile = useQuery({
        queryKey: ["profile", id],
        queryFn: ({ signal }) => api.get<MemberProfile | OwnProfile>(`/api/users/${id}`, signal)
    })
    const mute = useMutation({
        mutationFn: (muted: boolean) => (muted ? api.post("/api/mutes", { targetId: id }) : api.delete(`/api/mutes?targetId=${id}`)),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["profile", id] })
            void queryClient.invalidateQueries({ queryKey: ["posts"] })
        }
    })
    const block = useMutation({
        mutationFn: () => api.post("/api/blocks", { targetId: id }),
        onSuccess: () => {
            toast("success", "Blocked. You can undo this in Settings › Safety.")
            queryClient.removeQueries({ queryKey: ["profile", id] })
            void queryClient.invalidateQueries({ queryKey: ["posts"] })
            void router.push("/")
        }
    })
    const data = profile.data
    const title = data ? `${data.displayName} (@${data.username})` : "Profile"
    if (profile.error) {
        const missing = profile.error instanceof ApiError && profile.error.code === "NOT_FOUND"
        return (
            <AppShell title="Profile">
                {missing ? <div className="card-flat"><EmptyState title={t.notFound}><p>{t.notFoundBody}</p></EmptyState></div> : <ErrorNotice error={profile.error} onRetry={() => void profile.refetch()} />}
            </AppShell>
        )
    }
    return (
        <AppShell title={title}>
            <Head><title>{`${title} · Mingrove`}</title></Head>
            {!data ? <div className="card"><Spinner label="Loading profile" /></div> : (
                <>
                    <section className="profile-card" aria-labelledby="profile-name">
                        <div className="profile-banner" aria-hidden>
                            <svg viewBox="0 0 680 112" preserveAspectRatio="xMidYMid slice" focusable="false">
                                <g fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round">
                                    <path d="M-20 120c40-70 110-96 170-96s120 26 170 96" /><path d="M300 120c40-70 110-96 170-96s120 26 170 96" />
                                    <path d="M140 120c30-50 80-70 120-70s90 20 120 70" /><path d="M460 120c30-50 80-70 120-70s90 20 120 70" />
                                </g>
                            </svg>
                        </div>
                        <div className="profile-content">
                            <div className="profile-header">
                                <Avatar name={data.displayName} src={data.avatar?.largeUrl} size="large" self={data.relationship.isSelf} />
                                <div className="row">
                                    {data.relationship.isSelf
                                        ? (
                                            <>
                                                <Button kind="secondary" onClick={() => setDialog("edit")}><Pencil aria-hidden />{t.edit}</Button>
                                                {/* The only way in to a member's own trends (P-040). */}
                                                <Link className="button secondary-button" href="/analytics/me"><BarChart3 aria-hidden />{t.activity}</Link>
                                            </>
                                        )
                                        : <FollowButton person={data} onChange={() => void profile.refetch()} />}
                                    {!data.relationship.isSelf && (
                                        <Menu label={`More actions for @${data.username}`} icon={<Ellipsis aria-hidden />}>
                                            {close => (
                                                <>
                                                    <MenuItem onSelect={() => { close(); mute.mutate(!data.relationship.isMuted) }}>
                                                        {data.relationship.isMuted ? <Volume2 aria-hidden size={20} /> : <VolumeX aria-hidden size={20} />}
                                                        {data.relationship.isMuted ? "Unmute" : "Mute"} @{data.username}
                                                    </MenuItem>
                                                    <MenuItem onSelect={() => { close(); setDialog("report") }}><Flag aria-hidden size={20} />Report @{data.username}</MenuItem>
                                                    <MenuItem danger onSelect={() => { close(); setDialog("block") }}><Ban aria-hidden size={20} />Block @{data.username}</MenuItem>
                                                </>
                                            )}
                                        </Menu>
                                    )}
                                </div>
                            </div>
                            <div className="profile-name">
                                <h1 id="profile-name" dir="auto">{data.displayName}</h1>
                                <span className="handle">@{data.username}</span>
                            </div>
                            {data.bio && <p className="profile-bio user-text" dir="auto">{data.bio}</p>}
                            <p className="profile-joined"><CalendarDays aria-hidden />{t.joined(data.createdAt)}</p>
                            <div className="counts">
                                <div><span className="n">{data.counts.posts}</span><span className="l">posts</span></div>
                                <Link href={`/profile/${id}?tab=followers`}><span className="n">{data.counts.followers}</span><span className="l">followers</span></Link>
                                <Link href={`/profile/${id}?tab=following`}><span className="n">{data.counts.following}</span><span className="l">following</span></Link>
                            </div>
                            {data.relationship.isMuted && <p className="small secondary">{t.muted}</p>}
                            <ErrorNotice error={mute.error} />
                        </div>
                    </section>
                    <nav className="tabs" aria-label="Profile sections">
                        <Link className="tab" href={`/profile/${id}`} aria-current={tab === "posts" ? "page" : undefined}>{t.posts}</Link>
                        <Link className="tab" href={`/profile/${id}?tab=followers`} aria-current={tab === "followers" ? "page" : undefined}>{t.followers}</Link>
                        <Link className="tab" href={`/profile/${id}?tab=following`} aria-current={tab === "following" ? "page" : undefined}>{t.following}</Link>
                    </nav>
                    {tab === "posts" && <PostList queryKey={["posts", "profile", id]} path={`/api/posts?scope=profile&authorId=${id}&limit=20`} empty={<NoPosts title={t.noPosts} />} />}
                    {tab !== "posts" && <PeopleList id={id} relation={tab} />}
                    {dialog === "edit" && "updatedAt" in data && <ProfileForm profile={data} onClose={() => setDialog(null)} />}
                    {dialog === "report" && <ReportDialog targetKind="USER" targetId={id} label={`@${data.username}`} onClose={() => setDialog(null)} />}
                    {dialog === "block" && (
                        <ConfirmDialog title={`Block @${data.username}?`} body="You won't see each other's posts or profiles, and any follows between you are removed. They aren't notified."
                            confirmLabel="Block" danger pending={block.isPending} error={block.error} onConfirm={() => block.mutate()} onCancel={() => setDialog(null)} />
                    )}
                </>
            )}
        </AppShell>
    )
}
