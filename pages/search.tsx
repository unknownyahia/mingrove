import { Search } from "lucide-react"
import Head from "next/head"
import Link from "next/link"
import { useRouter } from "next/router"
import { useState } from "react"
import { AppShell } from "@/components/AppShell"
import { PersonRow } from "@/components/People"
import { PostCard } from "@/components/Posts"
import { EmptyState, ErrorNotice, LoadMore, Spinner } from "@/components/ui"
import { usePagedList } from "@/lib/client/hooks"
import type { MemberProfile, PostDto } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Search",
    label: "Search Mingrove",
    people: "People",
    posts: "Posts",
    prompt: "Search for people by name or handle, or for words in posts.",
    none: "No results",
    noneBody: "Try fewer or different words."
}

export const getServerSideProps = guard("member")

export default function SearchPage() {
    const router = useRouter()
    const type = router.query.type === "posts" ? "posts" : "people"
    const q = typeof router.query.q === "string" ? router.query.q.trim() : ""
    const [input, setInput] = useState(q)
    const [shownQ, setShownQ] = useState(q)
    if (q !== shownQ) {
        // Adjust the field when the URL query changes (back and forward navigation).
        setShownQ(q)
        setInput(q)
    }
    const path = q ? `/api/search?type=${type}&q=${encodeURIComponent(q)}&limit=20` : null
    // Post results share the "posts" cache prefix so likes and saves update in place.
    const list = usePagedList<MemberProfile | PostDto>(type === "posts" ? ["posts", "search", q] : ["people", "global-search", q], path)
    function submit(event: React.FormEvent) {
        event.preventDefault()
        const next = input.trim()
        void router.push({ pathname: "/search", query: next ? { q: next, type } : { type } })
    }
    return (
        <AppShell title={t.title}>
            <Head><title>{`${q ? `${q} – ` : ""}${t.title} · Mingrove`}</title></Head>
            <h1>{t.title}</h1>
            <form role="search" className="field" onSubmit={submit}>
                <label htmlFor="search-input">{t.label}</label>
                <div className="input-group">
                    <input id="search-input" className="input" type="search" value={input} onChange={event => setInput(event.target.value)} maxLength={80} autoComplete="off" />
                    <button type="submit" className="button icon-only" aria-label="Search"><Search aria-hidden /></button>
                </div>
            </form>
            <nav className="tabs" aria-label="Result type">
                <Link className="tab" href={{ pathname: "/search", query: q ? { q, type: "people" } : { type: "people" } }} aria-current={type === "people" ? "page" : undefined}>{t.people}</Link>
                <Link className="tab" href={{ pathname: "/search", query: q ? { q, type: "posts" } : { type: "posts" } }} aria-current={type === "posts" ? "page" : undefined}>{t.posts}</Link>
            </nav>
            {!q && <p className="secondary">{t.prompt}</p>}
            {q && list.isPending && <Spinner label="Searching" />}
            <ErrorNotice error={list.error} onRetry={() => void list.refetch()} />
            {q && !list.isPending && !list.error && list.items.length === 0 && <div className="card-flat"><EmptyState icon={<Search aria-hidden />} title={t.none}><p>{t.noneBody}</p></EmptyState></div>}
            {list.items.length > 0 && (
                <section className={type === "people" ? "card-flat card-list" : "post-list"} aria-live="polite" aria-label="Results">
                    {type === "people"
                        ? (list.items as MemberProfile[]).map(person => <PersonRow key={person.id} person={person} />)
                        : (list.items as PostDto[]).map(post => <PostCard key={post.id} post={post} />)}
                </section>
            )}
            <LoadMore hasMore={Boolean(list.hasNextPage)} pending={list.isFetchingNextPage} onLoad={() => void list.fetchNextPage()} />
        </AppShell>
    )
}
