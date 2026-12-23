import { Search, Users } from "lucide-react"
import Head from "next/head"
import { useRouter } from "next/router"
import { useEffect, useState } from "react"
import { AppShell } from "@/components/AppShell"
import { PersonRow } from "@/components/People"
import { EmptyState, ErrorNotice, LoadMore, Spinner } from "@/components/ui"
import { usePagedList } from "@/lib/client/hooks"
import type { MemberProfile } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Discover people",
    search: "Search people by name or handle",
    suggested: "Suggested for you",
    results: (q: string) => `People matching “${q}”`,
    none: "No one matches that search",
    noneBody: "Try a different spelling or a handle.",
    noSuggestions: "No suggestions right now"
}

export const getServerSideProps = guard("member")

export default function DiscoverPage() {
    const router = useRouter()
    const initial = typeof router.query.q === "string" ? router.query.q : ""
    const [input, setInput] = useState(initial)
    const [q, setQ] = useState(initial.trim())
    useEffect(() => {
        const timer = setTimeout(() => {
            const next = input.trim()
            setQ(next)
            // Update the address only when the search changed. Replacing it while
            // the member is already on the way to a profile cancelled that
            // navigation, so a click on a result could be lost (P-034).
            const current = typeof router.query.q === "string" ? router.query.q : ""
            if (next !== current) void router.replace({ pathname: "/users", query: next ? { q: next } : {} }, undefined, { shallow: true })
        }, 300)
        const leaving = (url: string) => {
            if (!url.startsWith("/users")) clearTimeout(timer)
        }
        router.events.on("routeChangeStart", leaving)
        return () => {
            clearTimeout(timer)
            router.events.off("routeChangeStart", leaving)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [input])
    const path = q ? `/api/users?mode=people&q=${encodeURIComponent(q)}&limit=20` : "/api/users?mode=suggested&limit=10"
    const list = usePagedList<MemberProfile>(["people", q ? "search" : "suggested", q], path)
    return (
        <AppShell title={t.title} rail={false}>
            <Head><title>{`${t.title} · Mingrove`}</title></Head>
            <h1>{t.title}</h1>
            <form role="search" className="field" onSubmit={event => event.preventDefault()}>
                <label htmlFor="people-search">{t.search}</label>
                <div className="input-group">
                    <input id="people-search" className="input" type="search" value={input} onChange={event => setInput(event.target.value)} maxLength={80} autoComplete="off" />
                </div>
            </form>
            <h2 className="section-title">{q ? t.results(q) : t.suggested}</h2>
            {list.isPending && <Spinner />}
            {list.error && <ErrorNotice error={list.error} onRetry={() => void list.refetch()} />}
            {!list.isPending && !list.error && list.items.length === 0 && (
                <div className="card-flat">
                    {q ? <EmptyState icon={<Search aria-hidden />} title={t.none}><p>{t.noneBody}</p></EmptyState> : <EmptyState icon={<Users aria-hidden />} title={t.noSuggestions} />}
                </div>
            )}
            {list.items.length > 0 && <section className="card-flat card-list" aria-live="polite">{list.items.map(person => <PersonRow key={person.id} person={person} />)}</section>}
            <LoadMore hasMore={Boolean(list.hasNextPage)} pending={list.isFetchingNextPage} onLoad={() => void list.fetchNextPage()} />
        </AppShell>
    )
}
