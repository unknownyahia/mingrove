import { useQuery } from "@tanstack/react-query"
import Head from "next/head"
import { AppShell } from "@/components/AppShell"
import { ErrorNotice, Spinner, Time } from "@/components/ui"
import { api } from "@/lib/client/api"
import type { CommunityStatsDto } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Community statistics",
    updated: "Updated",
    members: ["Members", "Active accounts that others can see."],
    posts: ["Posts", "Visible posts from those members."],
    comments: ["Replies", "Visible replies on visible posts."],
    likes: ["Likes", "Likes on visible posts."],
    follows: ["Follows", "Follow connections between visible members."],
    avgPosts: ["Posts per member", "Posts divided by members."],
    avgFollowers: ["Followers per member", "Follows divided by members."],
    word: ["Most used word", "The most frequent word in visible posts, ignoring common words."]
}

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

function Metric({ label, value, definition, word = false }: { label: string; value: string; definition: string; word?: boolean }) {
    return (
        <div className="metric">
            <span className="secondary">{label}</span>
            <span className={`value ${word ? "word" : ""}`} dir={word ? "auto" : undefined}>{value}</span>
            <span className="definition">{definition}</span>
        </div>
    )
}

export const getServerSideProps = guard("member")

export default function StatsPage() {
    const stats = useQuery({ queryKey: ["stats"], queryFn: ({ signal }) => api.get<CommunityStatsDto>("/api/stats", signal) })
    const data = stats.data
    return (
        <AppShell title={t.title} rail={false}>
            <Head><title>{`${t.title} · Mingrove`}</title></Head>
            <div className="page-header">
                <h1>{t.title}</h1>
                {data && <span className="small secondary">{t.updated} <Time iso={data.computedAt} /></span>}
            </div>
            {stats.isPending && <Spinner />}
            <ErrorNotice error={stats.error} onRetry={() => void stats.refetch()} />
            {data && (
                <div className="metric-grid">
                    <Metric label={t.members[0]} value={number.format(data.totalUsers)} definition={t.members[1]} />
                    <Metric label={t.posts[0]} value={number.format(data.totalPosts)} definition={t.posts[1]} />
                    <Metric label={t.comments[0]} value={number.format(data.totalComments)} definition={t.comments[1]} />
                    <Metric label={t.likes[0]} value={number.format(data.totalLikes)} definition={t.likes[1]} />
                    <Metric label={t.follows[0]} value={number.format(data.totalFollows)} definition={t.follows[1]} />
                    <Metric label={t.avgPosts[0]} value={number.format(data.averagePostsPerUser)} definition={t.avgPosts[1]} />
                    <Metric label={t.avgFollowers[0]} value={number.format(data.averageFollowersPerUser)} definition={t.avgFollowers[1]} />
                    <Metric label={t.word[0]} word value={data.mostFrequentWord.word ?? "—"}
                        definition={data.mostFrequentWord.word ? `Used ${number.format(data.mostFrequentWord.count)} times. ${t.word[1]}` : t.word[1]} />
                </div>
            )}
        </AppShell>
    )
}
