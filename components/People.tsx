import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Search, UserCheck, UserPlus } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/router"
import { useId, useState } from "react"
import { api } from "@/lib/client/api"
import type { CommunityStatsDto, MemberProfile, MemberSummary } from "@/lib/client/types"
import { Avatar, Button, ErrorNotice, Spinner } from "./ui"

export function PersonLink({ person }: { person: MemberSummary }) {
    return (
        <Link className="name" href={`/profile/${person.id}`}>
            <span dir="auto">{person.displayName}</span> <span className="handle">@{person.username}</span>
        </Link>
    )
}

export function FollowButton({ person, onChange }: { person: Pick<MemberProfile, "id" | "displayName" | "relationship">; onChange?: (following: boolean) => void }) {
    const queryClient = useQueryClient()
    const [following, setFollowing] = useState(person.relationship.isFollowing)
    const mutation = useMutation({
        mutationFn: (next: boolean) => (next ? api.post<{ following: boolean }>("/api/follows", { targetId: person.id }) : api.delete<{ following: boolean }>(`/api/follows?targetId=${person.id}`)),
        onMutate: next => setFollowing(next),
        onError: () => setFollowing(person.relationship.isFollowing),
        onSuccess: result => {
            setFollowing(result.following)
            onChange?.(result.following)
            void queryClient.invalidateQueries({ queryKey: ["posts"] })
            void queryClient.invalidateQueries({ queryKey: ["profile", person.id] })
            void queryClient.invalidateQueries({ queryKey: ["people"] })
        }
    })
    if (person.relationship.isSelf || !person.relationship.canInteract) return null
    return (
        <Button kind={following ? "secondary" : "primary"} className="small-button" pending={mutation.isPending} aria-pressed={following}
            onClick={() => mutation.mutate(!following)}>
            {following ? <UserCheck aria-hidden /> : <UserPlus aria-hidden />}
            {following ? "Following" : "Follow"}
            <span className="visually-hidden"> {person.displayName}</span>
        </Button>
    )
}

export function PersonRow({ person, compact = false }: { person: MemberProfile; compact?: boolean }) {
    if (compact) {
        return (
            <div className="person">
                <Avatar name={person.displayName} src={person.avatar?.smallUrl} size="small" />
                <div className="grow who">
                    <Link className="name" href={`/profile/${person.id}`}>
                        <span dir="auto">{person.displayName}</span> <span className="visually-hidden">@{person.username}</span>
                    </Link>
                    <span className="bio" dir="auto">{person.bio || `@${person.username}`}</span>
                </div>
                <FollowButton person={person} />
            </div>
        )
    }
    return (
        <div className="person">
            <Avatar name={person.displayName} src={person.avatar?.smallUrl} />
            <div className="grow stack-tight">
                <PersonLink person={person} />
                {person.bio && <p className="secondary small user-text" dir="auto">{person.bio}</p>}
            </div>
            <FollowButton person={person} />
        </div>
    )
}

export function Suggestions() {
    const query = useQuery({
        queryKey: ["people", "suggested"],
        queryFn: ({ signal }) => api.page<MemberProfile>("/api/users?mode=suggested&limit=3", signal)
    })
    return (
        <section className="rail-card" aria-labelledby="suggestions-title">
            <h2 id="suggestions-title">Who to follow</h2>
            {query.isPending && <Spinner />}
            {query.error && <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />}
            {query.data?.items.length === 0 && <p className="secondary small">You're following everyone we can suggest right now.</p>}
            {Boolean(query.data?.items.length) && <div className="card-list">{query.data?.items.map(person => <PersonRow key={person.id} person={person} compact />)}</div>}
            <Link className="more" href="/users">Find more people</Link>
        </section>
    )
}

function RailSearch() {
    const router = useRouter()
    const id = useId()
    const [q, setQ] = useState("")
    return (
        <form className="rail-search" role="search" action="/search" onSubmit={event => {
            event.preventDefault()
            if (q.trim()) void router.push({ pathname: "/search", query: { q: q.trim() } })
        }}>
            <label htmlFor={id} className="visually-hidden">Search people and posts</label>
            <Search aria-hidden />
            <input id={id} className="input" type="search" name="q" value={q} onChange={event => setQ(event.target.value)} placeholder="Search people and posts" maxLength={80} autoComplete="off" />
        </form>
    )
}

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })

// A summary of the community statistics (the full page is /stats).
function CommunityCard() {
    const stats = useQuery({ queryKey: ["stats"], queryFn: ({ signal }) => api.get<CommunityStatsDto>("/api/stats", signal) })
    const data = stats.data
    if (!data) return null
    return (
        <section className="community-card" aria-labelledby="community-title">
            <div className="row-between">
                <h2 id="community-title">Community</h2>
                <Link href="/stats">Statistics</Link>
            </div>
            <dl>
                <div><dt>members</dt><dd>{number.format(data.totalUsers)}</dd></div>
                <div><dt>posts</dt><dd>{number.format(data.totalPosts)}</dd></div>
                <div><dt>posts each</dt><dd>{number.format(data.averagePostsPerUser)}</dd></div>
            </dl>
            {data.mostFrequentWord.word && (
                <p className="words"><span>Most used word</span><span className="chip" dir="auto">{data.mostFrequentWord.word}</span></p>
            )}
        </section>
    )
}

export function Rail() {
    const router = useRouter()
    return (
        <>
            {router.pathname !== "/search" && <RailSearch />}
            <Suggestions />
            {router.pathname !== "/stats" && <CommunityCard />}
        </>
    )
}
