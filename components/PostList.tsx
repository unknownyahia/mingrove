import type { QueryKey } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { usePagedList } from "@/lib/client/hooks"
import type { PostDto } from "@/lib/client/types"
import { PostCard } from "./Posts"
import { EmptyState, ErrorNotice, LoadMore, Spinner } from "./ui"

export function PostList({ queryKey, path, empty }: { queryKey: QueryKey; path: string | null; empty: ReactNode }) {
    const list = usePagedList<PostDto>(queryKey, path)
    if (list.isPending && path) return <div className="card"><Spinner label="Loading posts" /></div>
    if (list.error) return <ErrorNotice error={list.error} onRetry={() => void list.refetch()} />
    if (!list.items.length) return <div className="card-flat">{empty}</div>
    return (
        <>
            <section className="post-list" aria-label="Posts">
                {list.items.map(post => <PostCard key={post.id} post={post} />)}
            </section>
            <LoadMore hasMore={Boolean(list.hasNextPage)} pending={list.isFetchingNextPage} onLoad={() => void list.fetchNextPage()} />
        </>
    )
}

export function NoPosts({ title, children }: { title: string; children?: ReactNode }) {
    return <EmptyState title={title}>{children}</EmptyState>
}
