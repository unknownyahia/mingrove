import type { Tx } from "../db/transaction"
import { enqueueJob, jobKeys } from "../jobs"

// Moderation notices (D-36). When staff hide or restore a member's post or
// reply, or suspend or reinstate the account, the member is emailed what
// happened and the reason staff recorded. The notice names neither the
// moderator nor the reporter, and quotes only the member's own content.

export type NoticeAction = "CONTENT_HIDE" | "CONTENT_RESTORE" | "SUSPEND" | "UNSUSPEND"

export interface ModerationNotice {
    action: NoticeAction
    target: "post" | "comment" | "account"
    excerpt?: string
    reason: string
    at: Date
}

const NOTICE_ACTIONS = new Set<string>(["CONTENT_HIDE", "CONTENT_RESTORE", "SUSPEND", "UNSUSPEND"])
const EXCERPT_CODE_POINTS = 120

// Queued in the transaction that records the action, so a notice exists
// exactly when the action committed. Delivery happens in the worker.
export async function queueModerationNotice(tx: Tx, recipientId: number, actionId: string): Promise<void> {
    await enqueueJob(tx, { kind: "SEND_EMAIL", userId: recipientId, purpose: "MODERATION_NOTICE", actionId }, { dedupeKey: jobKeys.moderationNotice(actionId) })
}

export function excerpt(text: string, limit = EXCERPT_CODE_POINTS): string {
    const points = Array.from(text.replace(/\s+/g, " ").trim())
    return points.length > limit ? `${points.slice(0, limit - 1).join("").trimEnd()}…` : points.join("")
}

// What the recipient is told about one action, read at send time. Returns null
// when there is nothing truthful to say: the audit row is gone (retention), the
// action is not one members are told about, or the content is no longer theirs
// (deleted, or the reference does not match the recipient).
export async function loadModerationNotice(tx: Tx, recipient: { id: number; identityKey: string }, actionId: string): Promise<ModerationNotice | null> {
    const action = await tx.moderationAction.findUnique({
        where: { id: actionId },
        select: { action: true, targetKind: true, targetRef: true, reason: true, createdAt: true }
    })
    if (!action || !NOTICE_ACTIONS.has(action.action) || !action.reason) return null
    const separator = action.targetRef.indexOf(":")
    const kind = action.targetRef.slice(0, separator)
    const key = action.targetRef.slice(separator + 1)
    const base = { action: action.action as NoticeAction, reason: action.reason, at: action.createdAt }
    if (action.targetKind === "account") {
        return kind === "user" && key === recipient.identityKey ? { ...base, target: "account" } : null
    }
    if (action.targetKind === "post" && kind === "post") {
        const post = await tx.post.findFirst({ where: { resourceKey: key, authorId: recipient.id }, select: { content: true } })
        return post ? { ...base, target: "post", excerpt: excerpt(post.content) } : null
    }
    if (action.targetKind === "comment" && kind === "comment") {
        const comment = await tx.comment.findFirst({ where: { resourceKey: key, authorId: recipient.id }, select: { content: true } })
        return comment ? { ...base, target: "comment", excerpt: excerpt(comment.content) } : null
    }
    return null
}
