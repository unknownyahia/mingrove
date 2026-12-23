import { getConfig } from "../config"
import { db } from "../db/prisma"
import { ADVISORY, tryAdvisoryXactLock, withTransaction } from "../db/transaction"
import { purgeExpiredReceipts } from "../idempotency"
import { enqueueJob, jobKeys } from "../jobs"
import { expireStagedMedia, releaseOrphanedAttachments } from "../media/service"
import { log } from "../observability/logger"
import { expireJournal, journalLagSeconds, shipAll } from "../privacy/journal"
import { appendJournal, journalScope } from "../privacyJournal"
import { releaseExpiredReservations } from "../quota"
import { purgeExpiredRateLimits } from "../rateLimit"
import { refreshStatistics } from "../stats/service"
import { purgeAccount } from "../account/purge"
import { removeExportObject } from "../account/jobs"

// Periodic worker tasks (MINGROVE section 6.6). Each takes a one-key advisory
// lock so only one worker runs it, even with two workers started.

// Holds a transaction-scoped advisory lock for the whole task. The task's own
// work runs on other pooled connections; this connection only keeps the lock.
async function singleton<T>(key: bigint, work: () => Promise<T>): Promise<T | null> {
    let result: T | null = null
    await db().$transaction(async tx => {
        if (!(await tryAdvisoryXactLock(tx, key))) return
        result = await work()
    }, { maxWait: 5_000, timeout: 15 * 60_000 })
    return result
}

export async function runJournalShipping() {
    const shipped = await shipAll()
    const lag = await journalLagSeconds()
    if (lag > 300) log.alert("journal_shipping_lag", { detail: "privacy journal shipping lag above five minutes", lagSeconds: Math.round(lag) })
    return shipped
}

export async function runStatisticsRefresh() {
    return singleton(ADVISORY.statisticsRefresh, refreshStatistics)
}

const DAY = "1 day"

// Due lifecycle work: purges whose grace ended, abandoned unverified
// registrations (14 days) and voluntary deactivations past retention (180 days).
export async function runLifecycleSweep() {
    return singleton(ADVISORY.lifecycleSweep, async () => {
        const due = await db().$queryRaw<{ id: string }[]>`
            SELECT d.id::text AS id FROM "AccountDeletion" d
            WHERE d.state = 'REQUESTED' AND d."graceEndsAt" <= now()
              AND NOT EXISTS (SELECT 1 FROM "MaintenanceJob" j WHERE j."dedupeKey" = 'deletion:' || d.id::text AND j.state IN ('QUEUED', 'RUNNING'))
            LIMIT 50`
        for (const { id } of due) {
            await withTransaction(tx => enqueueJob(tx, { kind: "FINALIZE_DELETION", deletionId: id }, { dedupeKey: jobKeys.deletion(id), resourceKey: id }))
            log.alert("deletion_overdue", { detail: "account deletion overdue; purge re-queued", deletionId: id })
        }
        const expired = await db().$queryRaw<{ id: number; identityKey: string; lifecycle: string }[]>`
            SELECT id, "identityKey"::text AS "identityKey", lifecycle::text AS lifecycle FROM "User"
            WHERE (lifecycle = 'PENDING_EMAIL' AND "createdAt" < now() - interval '14 days')
               OR (lifecycle = 'DEACTIVATED' AND "deactivatedAt" < now() - interval '180 days')
            LIMIT 50`
        for (const user of expired) {
            await withTransaction(async tx => {
                const locked = await tx.$queryRaw<{ lifecycle: string; moderation: string; role: string }[]>`
                    SELECT lifecycle::text AS lifecycle, moderation::text AS moderation, role::text AS role FROM "User" WHERE id = ${user.id} FOR UPDATE`
                if (!locked[0] || locked[0].lifecycle !== user.lifecycle) return
                await purgeAccount(tx, user.id)
                await appendJournal(tx, journalScope.account(user.identityKey), "ACCOUNT_STATE", {
                    lifecycle: locked[0].lifecycle as "DEACTIVATED", moderation: locked[0].moderation as "CLEAR", role: locked[0].role as "MEMBER", purged: true, by: "system"
                })
            })
        }
        return { requeued: due.length, purged: expired.length }
    })
}

// Hourly retention sweep (MINGROVE section 9, retention table).
export async function runRetentionSweep() {
    return singleton(ADVISORY.retentionSweep, async () => {
        const counts: Record<string, number> = {}
        counts.receipts = await purgeExpiredReceipts()
        counts.rateLimits = await purgeExpiredRateLimits()
        counts.reservations = await releaseExpiredReservations()
        await withTransaction(async tx => {
            counts.stagedMedia = (await expireStagedMedia(tx)).length
            counts.orphanedMedia = (await releaseOrphanedAttachments(tx)).length
        })
        // Auth records: expired or used ones go after 24 hours.
        counts.sessions = await db().$executeRaw`DELETE FROM "Session" WHERE ("revokedAt" IS NOT NULL AND "revokedAt" < now() - ${DAY}::interval) OR LEAST("idleExpiresAt", "absoluteExpiresAt") < now() - ${DAY}::interval`
        counts.challenges = await db().$executeRaw`DELETE FROM "AuthChallenge" WHERE ("consumedAt" IS NOT NULL AND "consumedAt" < now() - ${DAY}::interval) OR "expiresAt" < now() - ${DAY}::interval`
        counts.tokens = await db().$executeRaw`DELETE FROM "AccountToken" WHERE COALESCE("consumedAt", "invalidatedAt", "expiresAt") < now() - ${DAY}::interval AND ("consumedAt" IS NOT NULL OR "invalidatedAt" IS NOT NULL OR "expiresAt" < now())`
        await db().$executeRaw`UPDATE "MfaEnrollment" SET state = 'REVOKED', "revokedAt" = now(), "pendingExpiresAt" = NULL WHERE state = 'PENDING' AND "pendingExpiresAt" < now()`
        counts.enrollments = await db().$executeRaw`DELETE FROM "MfaEnrollment" WHERE state = 'REVOKED' AND "revokedAt" < now() - ${DAY}::interval`
        counts.invites = await db().$executeRaw`DELETE FROM "DemoInvite" WHERE "expiresAt" < now() - interval '7 days'`
        // Exports: expire after 24 hours, remove objects, keep metadata seven days.
        await db().$executeRaw`UPDATE "AccountExport" SET state = 'EXPIRED', "updatedAt" = now() WHERE state = 'READY' AND "expiresAt" < now()`
        const stale = await db().$queryRaw<{ id: string }[]>`
            SELECT id::text AS id FROM "AccountExport" WHERE state IN ('EXPIRED', 'CANCELED', 'FAILED') AND "objectKey" IS NOT NULL LIMIT 100`
        for (const { id } of stale) await removeExportObject(id)
        counts.exports = await db().$executeRaw`DELETE FROM "AccountExport" WHERE state IN ('EXPIRED', 'CANCELED', 'FAILED') AND "objectKey" IS NULL AND "updatedAt" < now() - interval '7 days'`
        counts.media = await db().$executeRaw`DELETE FROM "MediaAsset" WHERE state = 'DELETED' AND "removedAt" < now() - interval '7 days'`
        // Moderation evidence and audit rows past their retention date.
        counts.audit = await db().$executeRaw`DELETE FROM "ModerationAction" WHERE "retentionUntil" < now()`
        counts.reports = await db().$executeRaw`DELETE FROM "Report" WHERE "retentionUntil" IS NOT NULL AND "retentionUntil" < now()`
        // V2 notices and events: 180 days.
        counts.notifications = await db().$executeRaw`DELETE FROM "Notification" WHERE "occurredAt" < now() - interval '180 days'`
        counts.events = await db().$executeRaw`DELETE FROM "ActivityEvent" WHERE "occurredAt" < now() - interval '180 days'`
        counts.journal = await expireJournal()
        counts.jobs = await db().$executeRaw`DELETE FROM "MaintenanceJob" WHERE (state IN ('SUCCEEDED', 'CANCELED') AND "finishedAt" < now() - interval '7 days') OR (state = 'FAILED' AND "finishedAt" < now() - interval '30 days')`
        log.info("retention sweep", counts)
        return counts
    })
}

export function statisticsInterval() {
    return getConfig().STATS_REFRESH_SECONDS
}
