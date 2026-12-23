import { randomUUID } from "node:crypto"
import type { Tx } from "./db/transaction"

// The durable job queue (MaintenanceJob, MINGROVE section 6.6). Services insert
// jobs inside their transaction; the worker claims and runs them. Every job has
// one unique dedupe key; a finished job with the same key is re-armed instead
// of duplicated, and a queued or running one is left alone.

export type JobKind = "SEND_EMAIL" | "GENERATE_EXPORT" | "FINALIZE_DELETION" | "DELETE_MEDIA" | "RETENTION_SWEEP" | "REFRESH_STATISTICS" | "SHIP_PRIVACY_JOURNAL"

// Purposes with a link create or refresh a one-time token when sent; the others are notices.
// MODERATION_NOTICE tells a member about one staff action (actionId) on their
// account or content, with the recorded reason (D-36).
export type EmailPurpose = "VERIFY_EMAIL" | "RESET_PASSWORD" | "RECOVER_FACTOR" | "FACTOR_RECOVERED" | "FACTOR_FAILURES" | "EXPORT_READY" | "RESTORE_NOTICE" | "MODERATION_NOTICE"

export type JobPayload =
    | { kind: "SEND_EMAIL"; userId: number; purpose: EmailPurpose; actionId?: string }
    | { kind: "GENERATE_EXPORT"; exportId: string }
    | { kind: "FINALIZE_DELETION"; deletionId: string }
    | { kind: "DELETE_MEDIA"; assetId: string }

export interface EnqueueOptions {
    dedupeKey: string
    resourceKey?: string | null
    runAfter?: Date
}

export async function enqueueJob(tx: Tx, payload: JobPayload, options: EnqueueOptions): Promise<void> {
    const runAfter = options.runAfter ?? new Date(0)
    await tx.$executeRaw`
        INSERT INTO "MaintenanceJob" (id, kind, "resourceKey", "dedupeKey", payload, state, "runAfter", "updatedAt")
        VALUES (${randomUUID()}::uuid, ${payload.kind}::"JobKind", ${options.resourceKey ?? null}::uuid, ${options.dedupeKey},
                ${JSON.stringify(payload)}::jsonb, 'QUEUED', GREATEST(${runAfter}::timestamptz, now()), now())
        ON CONFLICT ("dedupeKey") DO UPDATE
        SET state = 'QUEUED', payload = EXCLUDED.payload, "runAfter" = EXCLUDED."runAfter", attempts = 0,
            "lastErrorCode" = NULL, "finishedAt" = NULL, "updatedAt" = now()
        WHERE "MaintenanceJob".state IN ('SUCCEEDED', 'FAILED', 'CANCELED')`
}

export async function cancelJob(tx: Tx, dedupeKey: string): Promise<void> {
    await tx.$executeRaw`
        UPDATE "MaintenanceJob" SET state = 'CANCELED', "finishedAt" = now(), "leaseToken" = NULL, "leaseUntil" = NULL, "updatedAt" = now()
        WHERE "dedupeKey" = ${dedupeKey} AND state IN ('QUEUED', 'RUNNING')`
}

export const jobKeys = {
    email: (purpose: EmailPurpose, userId: number) => `email:${purpose}:${userId}`,
    // One notice per staff action, so two quick actions never merge into one email.
    moderationNotice: (actionId: string) => `email:MODERATION_NOTICE:${actionId}`,
    export: (exportId: string) => `export:${exportId}`,
    deletion: (deletionId: string) => `deletion:${deletionId}`,
    media: (assetId: string) => `media:${assetId}`
}
