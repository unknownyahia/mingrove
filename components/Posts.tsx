import { type InfiniteData, useMutation, useQueryClient } from "@tanstack/react-query"
import { Ban, Bookmark, Ellipsis, Flag, Heart, ImagePlus, MessageCircle, Pencil, Share2, Trash2, VolumeX, X } from "lucide-react"
import Link from "next/link"
import { useEffect, useId, useRef, useState } from "react"
import { api, ApiError, newIdempotencyKey, type Page } from "@/lib/client/api"
import { useMember } from "@/lib/client/session"
import type { CommentDto, PostDto, StagedAssetDto } from "@/lib/client/types"
import { PersonLink } from "./People"
import { Avatar, Button, codePoints, ConfirmDialog, Dialog, ErrorNotice, fieldErrors, Menu, MenuItem, TextArea, TextField, Time, useToast } from "./ui"

// Post and reply components (MINGROVE section 7): PostCard, PostActions,
// Composer, ReplyForm, CommentList and the report dialog.

type PostPages = InfiniteData<Page<PostDto>>

// Applies an authoritative post update to every cached list and detail.
export function usePostCache() {
    const queryClient = useQueryClient()
    return {
        update(id: number, change: (post: PostDto) => PostDto) {
            queryClient.setQueriesData<PostPages>({ queryKey: ["posts"] }, data => data && {
                ...data,
                pages: data.pages.map(page => ({ ...page, items: page.items.map(item => (item.id === id ? change(item) : item)) }))
            })
            queryClient.setQueryData<PostDto>(["post", id], post => (post ? change(post) : post))
        },
        remove(id: number) {
            queryClient.setQueriesData<PostPages>({ queryKey: ["posts"] }, data => data && {
                ...data,
                pages: data.pages.map(page => ({ ...page, items: page.items.filter(item => item.id !== id) }))
            })
        },
        invalidate() {
            void queryClient.invalidateQueries({ queryKey: ["posts"] })
        }
    }
}

export const REPORT_REASONS = [
    ["HARASSMENT", "Harassment"],
    ["SPAM", "Spam"],
    ["HATE_OR_ABUSE", "Hate or abuse"],
    ["INAPPROPRIATE_CONTENT", "Inappropriate content"],
    ["IMPERSONATION", "Impersonation"],
    ["OTHER", "Something else"]
] as const

export function ReportDialog({ targetKind, targetId, label, onClose }: { targetKind: "USER" | "POST" | "COMMENT"; targetId: number; label: string; onClose: () => void }) {
    const [reason, setReason] = useState<string>("SPAM")
    const [explanation, setExplanation] = useState("")
    const [block, setBlock] = useState(false)
    const toast = useToast()
    const cache = usePostCache()
    const mutation = useMutation({
        mutationFn: () => api.post("/api/reports", { targetKind, targetId, reason, ...(explanation.trim() ? { explanation } : {}), ...(block ? { blockTarget: true } : {}) }),
        onSuccess: () => {
            toast("success", "Thanks. Our moderators will review your report.")
            if (block) cache.invalidate()
            onClose()
        }
    })
    return (
        <Dialog title={`Report ${label}`} onClose={onClose} actions={(
            <>
                <Button kind="secondary" onClick={onClose}>Cancel</Button>
                <Button pending={mutation.isPending} onClick={() => mutation.mutate()}>Send report</Button>
            </>
        )}>
            <fieldset className="stack-tight">
                <legend className="label">Reason</legend>
                {REPORT_REASONS.map(([value, text]) => (
                    <label key={value} className="checkbox">
                        <input type="radio" name="reason" value={value} checked={reason === value} onChange={() => setReason(value)} />
                        {text}
                    </label>
                ))}
            </fieldset>
            <TextArea label="Details (optional)" name="explanation" value={explanation} onChange={setExplanation} max={500} error={fieldErrors(mutation.error).explanation} />
            <label className="checkbox">
                <input type="checkbox" checked={block} onChange={event => setBlock(event.target.checked)} />
                Also block this member
            </label>
            <ErrorNotice error={mutation.error} />
        </Dialog>
    )
}

export function EditPostDialog({ post, onClose }: { post: PostDto; onClose: () => void }) {
    const [content, setContent] = useState(post.content)
    const cache = usePostCache()
    const mutation = useMutation({
        mutationFn: () => api.patch<PostDto>(`/api/posts/${post.id}`, { expectedVersion: post.version, content }),
        onSuccess: updated => {
            cache.update(post.id, () => updated)
            onClose()
        }
    })
    return (
        <Dialog title="Edit post" onClose={onClose} actions={(
            <>
                <Button kind="secondary" onClick={onClose}>Cancel</Button>
                <Button pending={mutation.isPending} disabled={!content.trim() || codePoints(content.trim()) > 280} onClick={() => mutation.mutate()}>Save</Button>
            </>
        )}>
            <TextArea label="Post" name="content" value={content} onChange={setContent} max={280} rows={4} error={fieldErrors(mutation.error).content} />
            {mutation.error instanceof ApiError && mutation.error.code === "STALE_VERSION"
                ? <ErrorNotice error={mutation.error} onRetry={() => { cache.invalidate(); onClose() }} />
                : <ErrorNotice error={mutation.error} />}
        </Dialog>
    )
}

// The image opens full size; the ALT badge shows its description to anyone
// who wants to read it (screen readers already get it as the alt text).
function PostImage({ image, detail }: { image: NonNullable<PostDto["image"]>; detail: boolean }) {
    const [open, setOpen] = useState(false)
    const id = useId()
    return (
        <figure className="post-image">
            <div className="frame">
                <a href={image.largeUrl} target="_blank" rel="noopener">
                    <img src={detail ? image.largeUrl : image.smallUrl} alt={image.altText} width={image.width} height={image.height} loading="lazy" />
                </a>
                {image.altText && (
                    <button type="button" className="alt-badge" aria-expanded={open} aria-controls={id} aria-label="ALT: image description" onClick={() => setOpen(value => !value)}>ALT</button>
                )}
            </div>
            {image.altText && <figcaption id={id} className="alt-text" dir="auto" hidden={!open}>{image.altText}</figcaption>}
        </figure>
    )
}

export function PostCard({ post, detail = false, onDeleted }: { post: PostDto; detail?: boolean; onDeleted?: () => void }) {
    const cache = usePostCache()
    const toast = useToast()
    const queryClient = useQueryClient()
    const [dialog, setDialog] = useState<null | "delete" | "report" | "edit" | "block" | "mute">(null)
    const like = useMutation({
        mutationFn: (liked: boolean) => (liked ? api.post<{ liked: boolean; likeCount: number }>("/api/likes", { postId: post.id }) : api.delete<{ liked: boolean; likeCount: number }>(`/api/likes?postId=${post.id}`)),
        onMutate: liked => cache.update(post.id, current => ({ ...current, viewer: { ...current.viewer, liked }, counts: { ...current.counts, likes: current.counts.likes + (liked ? 1 : -1) } })),
        onError: (_error, liked) => cache.update(post.id, current => ({ ...current, viewer: { ...current.viewer, liked: !liked }, counts: { ...current.counts, likes: current.counts.likes + (liked ? -1 : 1) } })),
        onSuccess: result => cache.update(post.id, current => ({ ...current, viewer: { ...current.viewer, liked: result.liked }, counts: { ...current.counts, likes: result.likeCount } }))
    })
    const save = useMutation({
        mutationFn: (saved: boolean) => (saved ? api.post<{ saved: boolean }>("/api/bookmarks", { postId: post.id }) : api.delete<{ saved: boolean }>(`/api/bookmarks?postId=${post.id}`)),
        onMutate: saved => cache.update(post.id, current => ({ ...current, viewer: { ...current.viewer, saved } })),
        onError: (_error, saved) => cache.update(post.id, current => ({ ...current, viewer: { ...current.viewer, saved: !saved } })),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["posts", "bookmarks"] })
    })
    const remove = useMutation({
        mutationFn: () => api.delete(`/api/posts/${post.id}`),
        onSuccess: () => {
            cache.remove(post.id)
            setDialog(null)
            toast("success", "Post deleted.")
            onDeleted?.()
        }
    })
    const relationship = useMutation({
        mutationFn: (kind: "block" | "mute") => api.post(kind === "block" ? "/api/blocks" : "/api/mutes", { targetId: post.author.id }),
        onSuccess: (_result, kind) => {
            setDialog(null)
            cache.invalidate()
            toast("success", kind === "block" ? `You blocked ${post.author.displayName}.` : `You muted ${post.author.displayName}.`)
        }
    })
    async function share() {
        const url = `${window.location.origin}/post/${post.id}`
        try {
            if (navigator.share) await navigator.share({ url, title: "Mingrove post" })
            else {
                await navigator.clipboard.writeText(url)
                toast("success", "Link copied.")
            }
        } catch {
            // Sharing was cancelled.
        }
    }
    const account = useMember()
    // Short text-only posts are set large, like a pull quote.
    const large = !post.image && codePoints(post.content) <= 50 && !post.content.includes("\n")
    return (
        <article className={`post ${detail ? "detail" : ""}`} aria-labelledby={`post-${post.id}-author`}>
            <Avatar name={post.author.displayName} src={post.author.avatar?.smallUrl} self={post.author.id === account?.id} />
            <div className="post-body">
                <div className="post-head">
                    <div className="post-meta" id={`post-${post.id}-author`}>
                        <PersonLink person={post.author} />
                        <span aria-hidden>·</span>
                        <Link href={`/post/${post.id}`} className="secondary"><Time iso={post.createdAt} /></Link>
                        {post.editedAt && <span className="edited"><span aria-hidden>· </span>edited</span>}
                    </div>
                    <Menu label={`More actions for this post by @${post.author.username}`} icon={<Ellipsis aria-hidden />}>
                        {close => (
                            <>
                                {post.capabilities.canEdit && <MenuItem onSelect={() => { close(); setDialog("edit") }}><Pencil aria-hidden size={20} />Edit</MenuItem>}
                                {post.capabilities.canDelete && <MenuItem danger onSelect={() => { close(); setDialog("delete") }}><Trash2 aria-hidden size={20} />Delete</MenuItem>}
                                {post.capabilities.canReport && <MenuItem onSelect={() => { close(); setDialog("report") }}><Flag aria-hidden size={20} />Report post</MenuItem>}
                                {post.capabilities.canReport && <MenuItem onSelect={() => { close(); setDialog("mute") }}><VolumeX aria-hidden size={20} />Mute @{post.author.username}</MenuItem>}
                                {post.capabilities.canReport && <MenuItem danger onSelect={() => { close(); setDialog("block") }}><Ban aria-hidden size={20} />Block @{post.author.username}</MenuItem>}
                            </>
                        )}
                    </Menu>
                </div>
                <p className={`user-text post-text ${large ? "large" : ""}`} dir="auto">{post.content}</p>
                {post.image && <PostImage image={post.image} detail={detail} />}
                <div className="post-actions">
                    <button type="button" className="action like" aria-pressed={post.viewer.liked} aria-label={`${post.viewer.liked ? "Unlike" : "Like"}. ${post.counts.likes} likes`}
                        disabled={like.isPending} onClick={() => like.mutate(!post.viewer.liked)}>
                        <Heart aria-hidden fill={post.viewer.liked ? "currentColor" : "none"} />
                        <span aria-hidden>{post.counts.likes}</span>
                    </button>
                    <Link className="action" href={`/post/${post.id}#replies`} aria-label={`Replies: ${post.counts.comments}`}>
                        <MessageCircle aria-hidden />
                        <span aria-hidden>{post.counts.comments}</span>
                    </Link>
                    <button type="button" className="action" aria-pressed={Boolean(post.viewer.saved)} aria-label={post.viewer.saved ? "Remove from saved" : "Save post"}
                        disabled={save.isPending} onClick={() => save.mutate(!post.viewer.saved)}>
                        <Bookmark aria-hidden fill={post.viewer.saved ? "currentColor" : "none"} />
                    </button>
                    <button type="button" className="action" aria-label="Share" title="Share" onClick={() => void share()}>
                        <Share2 aria-hidden />
                    </button>
                </div>
                <ErrorNotice error={like.error ?? save.error} />
            </div>
            {dialog === "delete" && <ConfirmDialog title="Delete this post?" body="The post, its replies and its image are removed. This can't be undone." confirmLabel="Delete" danger pending={remove.isPending} error={remove.error} onConfirm={() => remove.mutate()} onCancel={() => setDialog(null)} />}
            {dialog === "block" && <ConfirmDialog title={`Block @${post.author.username}?`} body="You won't see each other's posts or profiles, and any follows between you are removed. They aren't notified." confirmLabel="Block" danger pending={relationship.isPending} error={relationship.error} onConfirm={() => relationship.mutate("block")} onCancel={() => setDialog(null)} />}
            {dialog === "mute" && <ConfirmDialog title={`Mute @${post.author.username}?`} body="Their posts leave your feeds. You can still open their profile, and they aren't notified." confirmLabel="Mute" pending={relationship.isPending} error={relationship.error} onConfirm={() => relationship.mutate("mute")} onCancel={() => setDialog(null)} />}
            {dialog === "report" && <ReportDialog targetKind="POST" targetId={post.id} label="post" onClose={() => setDialog(null)} />}
            {dialog === "edit" && <EditPostDialog post={post} onClose={() => setDialog(null)} />}
        </article>
    )
}

export function Composer({ onPosted }: { onPosted?: (post: PostDto) => void }) {
    const account = useMember()
    const [content, setContent] = useState("")
    const [image, setImage] = useState<StagedAssetDto | null>(null)
    const [altText, setAltText] = useState("")
    const key = useRef(newIdempotencyKey())
    const fileInput = useRef<HTMLInputElement>(null)
    const textId = useId()
    const cache = usePostCache()
    // "New post" elsewhere links to /#compose: start typing straight away.
    useEffect(() => {
        if (window.location.hash === "#compose") document.querySelector<HTMLTextAreaElement>("#compose textarea")?.focus()
    }, [])
    const upload = useMutation({
        mutationFn: (file: File) => {
            const form = new FormData()
            form.append("purpose", "POST")
            form.append("file", file)
            return api.upload<StagedAssetDto>("/api/uploads", form, newIdempotencyKey())
        },
        onSuccess: staged => setImage(staged)
    })
    const publish = useMutation({
        // One key per logical post, reused on retry, so a retry never duplicates.
        mutationFn: () => api.post<PostDto>("/api/posts", { content, ...(image ? { imageAssetId: image.id, imageAltText: altText } : {}) }, { idempotencyKey: key.current }),
        onSuccess: post => {
            setContent("")
            setImage(null)
            setAltText("")
            key.current = newIdempotencyKey()
            cache.invalidate()
            onPosted?.(post)
        }
    })
    const length = codePoints(content.trim())
    const errors = fieldErrors(publish.error)
    return (
        <form className="card composer" id="compose" onSubmit={event => { event.preventDefault(); publish.mutate() }}>
            <div className="composer-main">
                {account && <Avatar name={account.displayName} src={account.profile.avatar?.smallUrl} self />}
                <div className="composer-fields">
                    <div className="field">
                        <label htmlFor={textId}>Share something</label>
                        <textarea id={textId} name="content" className="textarea" rows={2} value={content} onChange={event => setContent(event.target.value)} placeholder="What's growing?" dir="auto"
                            aria-invalid={errors.content ? true : undefined} aria-describedby={`${textId}-count${errors.content ? ` ${textId}-error` : ""}`} />
                        {errors.content && <span className="error" id={`${textId}-error`}>{errors.content}</span>}
                    </div>
                    {image && (
                        <div className="stack-tight">
                            <div className="image-preview">
                                <img src={image.smallUrl} alt="" width={image.width} height={image.height} />
                            </div>
                            <TextField label="Image description" name="imageAltText" value={altText} onChange={setAltText} maxLength={300} required error={errors.imageAltText}
                                hint="Describe the image for people who can't see it." />
                            <div className="row"><Button kind="secondary" className="small-button" onClick={() => { setImage(null); setAltText("") }}><X aria-hidden />Remove image</Button></div>
                        </div>
                    )}
                    <ErrorNotice error={upload.error ?? publish.error} />
                    <div className="composer-footer">
                        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="visually-hidden" id="composer-file" tabIndex={-1} aria-label="Image file"
                            onChange={event => { const file = event.target.files?.[0]; if (file) upload.mutate(file); event.target.value = "" }} />
                        {!image && (
                            <>
                                <Button kind="ghost" className="small-button" pending={upload.isPending} onClick={() => fileInput.current?.click()} aria-label="Add an image">
                                    <ImagePlus aria-hidden /> Image
                                </Button>
                                <span className="hint">Images need a description</span>
                            </>
                        )}
                        <span className="spacer" />
                        <span id={`${textId}-count`} className={`counter ${length > 280 ? "over" : ""}`} aria-live="polite">{length}/280</span>
                        <Button type="submit" pending={publish.isPending} disabled={!length || length > 280 || (image !== null && !altText.trim())}>Post</Button>
                    </div>
                </div>
            </div>
        </form>
    )
}

export function CommentItem({ comment, postId }: { comment: CommentDto; postId: number }) {
    const queryClient = useQueryClient()
    const [dialog, setDialog] = useState<null | "delete" | "report">(null)
    const remove = useMutation({
        mutationFn: () => api.delete(`/api/comments/${comment.id}`),
        onSuccess: () => {
            setDialog(null)
            void queryClient.invalidateQueries({ queryKey: ["comments", postId] })
            void queryClient.invalidateQueries({ queryKey: ["post", postId] })
        }
    })
    return (
        <div className="comment">
            <Avatar name={comment.author.displayName} src={comment.author.avatar?.smallUrl} size="small" />
            <div className="post-body">
                <div className="post-meta">
                    <PersonLink person={comment.author} />
                    <span aria-hidden>·</span>
                    <Time iso={comment.createdAt} />
                </div>
                <p className="user-text" dir="auto">{comment.content}</p>
                <div className="post-actions">
                    {comment.capabilities.canDelete && <button type="button" className="action" onClick={() => setDialog("delete")}><Trash2 aria-hidden />Delete</button>}
                    {comment.capabilities.canReport && <button type="button" className="action" onClick={() => setDialog("report")}><Flag aria-hidden />Report</button>}
                </div>
            </div>
            {dialog === "delete" && <ConfirmDialog title="Delete this reply?" body="This can't be undone." confirmLabel="Delete" danger pending={remove.isPending} error={remove.error} onConfirm={() => remove.mutate()} onCancel={() => setDialog(null)} />}
            {dialog === "report" && <ReportDialog targetKind="COMMENT" targetId={comment.id} label="reply" onClose={() => setDialog(null)} />}
        </div>
    )
}

export function ReplyForm({ postId }: { postId: number }) {
    const account = useMember()
    const [content, setContent] = useState("")
    const key = useRef(newIdempotencyKey())
    const textId = useId()
    const queryClient = useQueryClient()
    const mutation = useMutation({
        mutationFn: () => api.post<CommentDto>("/api/comments", { postId, content }, { idempotencyKey: key.current }),
        onSuccess: () => {
            setContent("")
            key.current = newIdempotencyKey()
            void queryClient.invalidateQueries({ queryKey: ["comments", postId] })
            void queryClient.invalidateQueries({ queryKey: ["post", postId] })
        }
    })
    const length = codePoints(content.trim())
    const error = fieldErrors(mutation.error).content
    return (
        <form className="card composer reply" onSubmit={event => { event.preventDefault(); mutation.mutate() }}>
            <div className="composer-main">
                {account && <Avatar name={account.displayName} src={account.profile.avatar?.smallUrl} size="small" self />}
                <div className="composer-fields">
                    <div className="field">
                        <label htmlFor={textId}>Reply</label>
                        <textarea id={textId} name="reply" className="textarea" rows={1} value={content} onChange={event => setContent(event.target.value)} placeholder="Add to the conversation" dir="auto"
                            aria-invalid={error ? true : undefined} aria-describedby={`${textId}-count${error ? ` ${textId}-error` : ""}`} />
                        {error && <span className="error" id={`${textId}-error`}>{error}</span>}
                    </div>
                    <ErrorNotice error={mutation.error} />
                    <div className="composer-footer">
                        <span className="spacer" />
                        <span id={`${textId}-count`} className={`counter ${length > 220 ? "over" : ""}`} aria-live="polite">{length}/220</span>
                        <Button type="submit" className="small-button" pending={mutation.isPending} disabled={!length || length > 220}>Reply</Button>
                    </div>
                </div>
            </div>
        </form>
    )
}
