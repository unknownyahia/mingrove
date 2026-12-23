import { db } from "../db/prisma"
import type { JobKind } from "../jobs"
import { log } from "../observability/logger"

// The durable job runner (MINGROVE section 6.6): claim due jobs with
// FOR UPDATE SKIP LOCKED and a lease, run them outside any transaction, then
// record the outcome. An expired lease makes a job claimable again, so every
// handler must be safe to run more than once.

export interface ClaimedJob {
    id: string
    kind: JobKind
    payload: unknown
    leaseToken: string
    attempts: number
}

export type JobHandler = (job: ClaimedJob) => Promise<void>

export class PermanentJobError extends Error {
    constructor(readonly code: string, message?: string) {
        super(message ?? code)
    }
}

const handlers = new Map<JobKind, JobHandler>()
export const MAX_ATTEMPTS = 5
const LEASE_MS = 120_000

export function registerJobHandler(kind: JobKind, handler: JobHandler) {
    handlers.set(kind, handler)
}

export async function claimJobs(limit: number, kinds?: JobKind[]): Promise<ClaimedJob[]> {
    const kindFilter = kinds?.length ? kinds : null
    return db().$queryRaw<ClaimedJob[]>`
        UPDATE "MaintenanceJob" j
        SET state = 'RUNNING', "leaseToken" = gen_random_uuid(), "leaseUntil" = now() + make_interval(secs => ${LEASE_MS / 1000}),
            attempts = j.attempts + 1, "updatedAt" = now()
        WHERE j.id IN (
            SELECT id FROM "MaintenanceJob"
            WHERE ((state = 'QUEUED' AND "runAfter" <= now()) OR (state = 'RUNNING' AND "leaseUntil" < now()))
              AND (${kindFilter}::text[] IS NULL OR kind::text = ANY(${kindFilter}::text[]))
            ORDER BY "runAfter", id
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED)
        RETURNING j.id::text AS id, j.kind::text AS kind, j.payload, j."leaseToken"::text AS "leaseToken", j.attempts`
}

function backoffSeconds(attempts: number) {
    return Math.min(3600, 15 * 2 ** (attempts - 1))
}

export async function runJob(job: ClaimedJob): Promise<"succeeded" | "retry" | "failed"> {
    const handler = handlers.get(job.kind)
    try {
        if (!handler) throw new PermanentJobError("NO_HANDLER")
        await handler(job)
        await db().$executeRaw`
            UPDATE "MaintenanceJob" SET state = 'SUCCEEDED', "finishedAt" = now(), "leaseToken" = NULL, "leaseUntil" = NULL,
                   "lastErrorCode" = NULL, "updatedAt" = now()
            WHERE id = ${job.id}::uuid AND "leaseToken" = ${job.leaseToken}::uuid`
        return "succeeded"
    } catch (error) {
        const permanent = error instanceof PermanentJobError
        const code = permanent ? error.code : (error as { code?: string })?.code?.toString().slice(0, 60) ?? "ERROR"
        const final = permanent || job.attempts >= MAX_ATTEMPTS
        log.warn("job failed", { jobId: job.id, kind: job.kind, attempts: job.attempts, errorCode: code, final, error })
        if (final) {
            await db().$executeRaw`
                UPDATE "MaintenanceJob" SET state = 'FAILED', "finishedAt" = now(), "leaseToken" = NULL, "leaseUntil" = NULL,
                       "lastErrorCode" = ${code}, "updatedAt" = now()
                WHERE id = ${job.id}::uuid AND "leaseToken" = ${job.leaseToken}::uuid`
            return "failed"
        }
        await db().$executeRaw`
            UPDATE "MaintenanceJob" SET state = 'QUEUED', "leaseToken" = NULL, "leaseUntil" = NULL, "lastErrorCode" = ${code},
                   "runAfter" = now() + make_interval(secs => ${backoffSeconds(job.attempts)}), "updatedAt" = now()
            WHERE id = ${job.id}::uuid AND "leaseToken" = ${job.leaseToken}::uuid`
        return "retry"
    }
}

// Runs due jobs until none are left (bounded). Tests call this directly.
export async function runPendingJobs(options: { kinds?: JobKind[]; max?: number; batch?: number } = {}): Promise<number> {
    const max = options.max ?? 100
    let ran = 0
    while (ran < max) {
        const jobs = await claimJobs(Math.min(options.batch ?? 5, max - ran), options.kinds)
        if (!jobs.length) break
        for (const job of jobs) {
            await runJob(job)
            ran++
        }
    }
    return ran
}
