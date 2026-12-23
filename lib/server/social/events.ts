import type { Tx } from "../db/transaction"

// V2 notifications and activity events, written inside the social transaction
// that causes them (MINGROVE sections 6.8 and 6.9; D-25).

export type ActivityKind =
    | "ACCOUNT_VERIFIED" | "ACCOUNT_DEACTIVATED" | "ACCOUNT_REACTIVATED" | "ACCOUNT_DELETED"
    | "POST_CREATED" | "POST_DELETED" | "COMMENT_CREATED" | "COMMENT_DELETED"
    | "LIKE_ADDED" | "LIKE_REMOVED" | "FOLLOW_ADDED" | "FOLLOW_REMOVED"

export async function recordActivity(tx: Tx, kind: ActivityKind, event: { actorId?: number | null; recipientId?: number | null; subjectKey?: string | null; occurredAt?: Date }) {
    await tx.$executeRaw`
        INSERT INTO "ActivityEvent" (kind, "actorId", "recipientId", "subjectKey", "occurredAt")
        VALUES (${kind}::"ActivityKind", ${event.actorId ?? null}, ${event.recipientId ?? null}, ${event.subjectKey ?? null}::uuid,
                COALESCE(${event.occurredAt ?? null}::timestamptz, now()))`
}

export const INBOX_CHANNEL = "mingrove_inbox"

export interface NotificationInput {
    kind: "LIKE" | "COMMENT" | "FOLLOW"
    recipientId: number
    actorId: number
    targetKey: string
    postId?: number | null
    commentId?: number | null
    sourceId: number
}

const PREFERENCE = { LIKE: "likes", COMMENT: "comments", FOLLOW: "follows" } as const

// Creates the notification only when the recipient is eligible, neither side
// blocks the other, the recipient does not mute the actor and their
// preferences allow it. Signals the recipient's inbox after commit.
export async function notify(tx: Tx, input: NotificationInput): Promise<boolean> {
    if (input.recipientId === input.actorId) return false
    const preference = PREFERENCE[input.kind]
    const dedupeKey = `${input.kind.toLowerCase()}:${input.sourceId}`
    const rows = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO "Notification" (id, "recipientId", "actorId", kind, "targetKey", "postId", "commentId", "dedupeKey", "occurredAt", "updatedAt")
        SELECT gen_random_uuid(), ${input.recipientId}, ${input.actorId}, ${input.kind}::"NotificationKind", ${input.targetKey}::uuid,
               ${input.postId ?? null}, ${input.commentId ?? null}, ${dedupeKey}, now(), now()
        FROM "User" r
        LEFT JOIN "NotificationPreference" np ON np."userId" = r.id
        WHERE r.id = ${input.recipientId}
          AND r.lifecycle = 'ACTIVE' AND r.moderation = 'CLEAR' AND r."emailVerifiedAt" IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM "Block" b WHERE (b."blockerId" = r.id AND b."blockedId" = ${input.actorId})
                                                      OR (b."blockerId" = ${input.actorId} AND b."blockedId" = r.id))
          AND NOT EXISTS (SELECT 1 FROM "Mute" m WHERE m."muterId" = r.id AND m."mutedId" = ${input.actorId})
          AND COALESCE(np."pauseAll", false) = false
          AND CASE ${preference}
                WHEN 'likes' THEN COALESCE(np.likes, true)
                WHEN 'comments' THEN COALESCE(np.comments, true)
                ELSE COALESCE(np.follows, true) END
        ON CONFLICT ("dedupeKey") DO NOTHING
        RETURNING id::text AS id`
    if (rows.length) await signalInbox(tx, input.recipientId)
    return rows.length > 0
}

export async function signalInbox(tx: Tx, recipientId: number) {
    await tx.$executeRaw`SELECT pg_notify(${INBOX_CHANNEL}, ${String(recipientId)})`
}

// Unlike and unfollow withdraw the notification for that source row.
export async function withdraw(tx: Tx, kind: "LIKE" | "COMMENT" | "FOLLOW", sourceId: number) {
    const rows = await tx.$queryRaw<{ recipientId: number }[]>`
        UPDATE "Notification" SET "withdrawnAt" = now(), "updatedAt" = now()
        WHERE "dedupeKey" = ${`${kind.toLowerCase()}:${sourceId}`} AND "withdrawnAt" IS NULL
        RETURNING "recipientId"`
    for (const row of rows) await signalInbox(tx, row.recipientId)
}

// A block suppresses unread notifications between the two members.
export async function suppressBetween(tx: Tx, a: number, b: number) {
    const rows = await tx.$queryRaw<{ recipientId: number }[]>`
        UPDATE "Notification" SET "suppressedAt" = now(), "updatedAt" = now()
        WHERE "suppressedAt" IS NULL AND "readAt" IS NULL
          AND (("recipientId" = ${a} AND "actorId" = ${b}) OR ("recipientId" = ${b} AND "actorId" = ${a}))
        RETURNING "recipientId"`
    for (const recipient of new Set(rows.map(row => row.recipientId))) await signalInbox(tx, recipient)
}
