import { useQuery } from "@tanstack/react-query"
import { ArrowLeft } from "lucide-react"
import Head from "next/head"
import Link from "next/link"
import { useRouter } from "next/router"
import { AppShell } from "@/components/AppShell"
import { CommentItem, PostCard, ReplyForm } from "@/components/Posts"
import { EmptyState, ErrorNotice, LoadMore, Spinner } from "@/components/ui"
import { api, ApiError } from "@/lib/client/api"
import { usePagedList } from "@/lib/client/hooks"
import type { CommentDto, PostDto } from "@/lib/client/types"
import { guard } from "@/lib/server/pages"

const t = {
    title: "Post",
    back: "Back to home",
    replies: "Replies",
    noReplies: "No replies yet",
    noRepliesBody: "Start the conversation.",
    gone: "This post isn't available",
    goneBody: "It may have been deleted, or it isn't visible to you."
}

export const getServerSideProps = guard<{ id: number }>("member", async (_view, ctx) => {
    const id = Number(ctx.params?.id)
    if (!Number.isSafeInteger(id) || id < 1) return { notFound: true }
    return { id }
})

export default function PostPage({ id }: { id: number }) {
    const router = useRouter()
    const post = useQuery({ queryKey: ["post", id], queryFn: ({ signal }) => api.get<PostDto>(`/api/posts/${id}`, signal) })
    const comments = usePagedList<CommentDto>(["comments", id], post.data ? `/api/posts/${id}/comments?limit=50` : null)
    const missing = post.error instanceof ApiError && post.error.code === "NOT_FOUND"
    return (
        <AppShell title={t.title}>
            <Head><title>{`${t.title} · Mingrove`}</title></Head>
            <Link href="/" className="back-link"><ArrowLeft aria-hidden size={18} />{t.back}</Link>
            {post.isPending && <div className="card"><Spinner label="Loading post" /></div>}
            {missing && <div className="card-flat"><EmptyState title={t.gone}><p>{t.goneBody}</p></EmptyState></div>}
            {post.error && !missing && <ErrorNotice error={post.error} onRetry={() => void post.refetch()} />}
            {post.data && (
                <>
                    <h1 className="visually-hidden">{`Post by ${post.data.author.displayName}`}</h1>
                    <PostCard post={post.data} detail onDeleted={() => void router.push("/")} />
                    <h2 id="replies" className="section-title">{t.replies} <span className="count">{post.data.counts.comments}</span></h2>
                    {post.data.capabilities.canReply && <ReplyForm postId={id} />}
                    {comments.isPending && <Spinner label="Loading replies" />}
                    {comments.error && <ErrorNotice error={comments.error} onRetry={() => void comments.refetch()} />}
                    {!comments.isPending && !comments.error && comments.items.length === 0 && <div className="card-flat"><EmptyState title={t.noReplies}><p>{t.noRepliesBody}</p></EmptyState></div>}
                    {comments.items.length > 0 && <section className="card-flat card-list" aria-labelledby="replies">{comments.items.map(comment => <CommentItem key={comment.id} comment={comment} postId={id} />)}</section>}
                    <LoadMore hasMore={Boolean(comments.hasNextPage)} pending={comments.isFetchingNextPage} onLoad={() => void comments.fetchNextPage()} />
                </>
            )}
        </AppShell>
    )
}
