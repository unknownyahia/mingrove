import { Image as ImageIcon } from "lucide-react"
import Head from "next/head"
import Link from "next/link"
import { useRouter } from "next/router"
import { AppShell } from "@/components/AppShell"
import { NoPosts, PostList } from "@/components/PostList"
import { Composer } from "@/components/Posts"
import { useHydrated } from "@/lib/client/external"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Home",
    following: "Following",
    latest: "Latest",
    emptyFollowing: "Your feed is quiet",
    emptyFollowingBody: "Follow people to see their posts here.",
    findPeople: "Find people to follow",
    emptyLatest: "No posts yet",
    imagesOnly: "Only posts with images",
    allPosts: "Show all posts",
    fromFollowing: "From people you follow",
    fromEveryone: "Latest from everyone"
}

export const getServerSideProps = guard("member")

export default function HomePage() {
    const router = useRouter()
    const scope = router.query.feed === "latest" ? "latest" : "following"
    const media = router.query.media === "only" ? "only" : "any"
    const path = `/api/posts?scope=${scope}&media=${media}&limit=20`
    // The date is the reader's own, so it renders after hydration.
    const hydrated = useHydrated()
    const today = hydrated ? new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) : ""
    return (
        <AppShell title={t.title}>
            <Head><title>{`${t.title} · Mingrove`}</title></Head>
            <div className="feed-header">
                <div>
                    <p className="eyebrow">{today}</p>
                    <h1>{t.title}</h1>
                </div>
                <nav className="tabs segmented" aria-label="Feed">
                    <Link className="tab" href="/" aria-current={scope === "following" ? "page" : undefined}>{t.following}</Link>
                    <Link className="tab" href="/?feed=latest" aria-current={scope === "latest" ? "page" : undefined}>{t.latest}</Link>
                </nav>
            </div>
            <Composer />
            <div className="row-between">
                <h2 className="section-label">{scope === "following" ? t.fromFollowing : t.fromEveryone}</h2>
                <Link className={`feed-filter ${media === "only" ? "active" : ""}`} href={{ pathname: "/", query: { ...(scope === "latest" ? { feed: "latest" } : {}), ...(media === "only" ? {} : { media: "only" }) } }}>
                    <ImageIcon aria-hidden />{media === "only" ? t.allPosts : t.imagesOnly}
                </Link>
            </div>
            <PostList queryKey={["posts", scope, media]} path={path} empty={
                scope === "following"
                    ? <NoPosts title={t.emptyFollowing}><p>{t.emptyFollowingBody}</p><Link className="button" href="/users">{t.findPeople}</Link></NoPosts>
                    : <NoPosts title={t.emptyLatest} />
            } />
        </AppShell>
    )
}
