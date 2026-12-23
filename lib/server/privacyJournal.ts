import type { Tx } from "./db/transaction"

// Privacy journal writers (D-10, D-11; MINGROVE section 6.5). An entry is
// appended in the same transaction as the change, after the scope's lock is
// held, so it exists exactly when the change committed. Payloads hold states
// and stable keys only, never member text.

export type PrivacyKind = "ACCOUNT_STATE" | "CREDENTIALS_CHANGED" | "PROFILE_CHANGED" | "BLOCK_STATE" | "CONTENT_STATE"

export const journalScope = {
    account: (identityKey: string) => `account:${identityKey}`,
    credentials: (identityKey: string) => `credentials:${identityKey}`,
    profile: (identityKey: string) => `profile:${identityKey}`,
    post: (resourceKey: string) => `post:${resourceKey}`,
    comment: (resourceKey: string) => `comment:${resourceKey}`,
    block: (blockerKey: string, blockedKey: string) => `block:${blockerKey}:${blockedKey}`
}

export type JournalActor = "member" | "staff" | "system"

export type AccountStatePayload = {
    lifecycle: "PENDING_EMAIL" | "PENDING_MFA" | "ACTIVE" | "DEACTIVATED" | "DELETION_PENDING"
    moderation: "CLEAR" | "SUSPENDED"
    role: "MEMBER" | "MODERATOR" | "ADMIN"
    graceEndsAt?: string
    purged?: boolean
    by: JournalActor
    actionId?: string
}
export type CredentialsChangedPayload = {
    reason: "PASSWORD_CHANGED" | "PASSWORD_RESET" | "MFA_REENROLLED" | "RECOVERY_CODES_REGENERATED" | "FACTOR_RECOVERED"
    by: JournalActor
}
export type ProfileChangedPayload = { fields: Array<"username" | "displayName" | "bio" | "avatar">; by: JournalActor }
export type BlockStatePayload = { blocked: boolean; by: JournalActor }
export type ContentStatePayload = { state: "DELETED" | "HIDDEN" | "VISIBLE" | "EDITED"; version?: number; by: JournalActor; actionId?: string }

type PayloadFor<K extends PrivacyKind> =
    K extends "ACCOUNT_STATE" ? AccountStatePayload :
    K extends "CREDENTIALS_CHANGED" ? CredentialsChangedPayload :
    K extends "PROFILE_CHANGED" ? ProfileChangedPayload :
    K extends "BLOCK_STATE" ? BlockStatePayload :
    ContentStatePayload

export async function appendJournal<K extends PrivacyKind>(tx: Tx, scopeKey: string, kind: K, payload: PayloadFor<K>): Promise<bigint> {
    const clean = JSON.parse(JSON.stringify(payload)) as object
    const rows = await tx.$queryRaw<{ seq: bigint }[]>`
        INSERT INTO "PrivacyJournal" ("scopeKey", kind, payload)
        VALUES (${scopeKey}, ${kind}::"PrivacyKind", ${JSON.stringify(clean)}::jsonb)
        RETURNING seq`
    return BigInt(rows[0].seq)
}
