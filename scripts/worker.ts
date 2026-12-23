// The maintenance worker (MINGROVE section 6.6; D-17): queued jobs every two
// seconds and the periodic tasks, in the same image as the web container.
//   npm run worker
import { writeFile } from "node:fs/promises"
import { getConfig } from "../lib/server/config"
import { disconnectDb } from "../lib/server/db/prisma"
import { log } from "../lib/server/observability/logger"
import { registerAllJobHandlers } from "../lib/server/worker/handlers"
import { runJournalShipping, runLifecycleSweep, runRetentionSweep, runStatisticsRefresh } from "../lib/server/worker/periodic"
import { claimJobs, runJob } from "../lib/server/worker/runner"

const config = getConfig()
registerAllJobHandlers()

let stopping = false
const HEARTBEAT = process.env.WORKER_HEARTBEAT_FILE ?? "/tmp/mingrove-worker-heartbeat"
const CONCURRENCY = 2

interface Periodic {
    name: string
    everyMs: number
    run: () => Promise<unknown>
    next: number
}

const periodic: Periodic[] = [
    { name: "journal", everyMs: 15_000, run: runJournalShipping, next: 0 },
    { name: "lifecycle", everyMs: 60_000, run: runLifecycleSweep, next: 0 },
    { name: "retention", everyMs: 3_600_000, run: runRetentionSweep, next: 0 }
]
if (config.STATS_REFRESH_SECONDS > 0) periodic.push({ name: "statistics", everyMs: config.STATS_REFRESH_SECONDS * 1000, run: runStatisticsRefresh, next: 0 })

async function jobsTick() {
    const jobs = await claimJobs(20)
    const queue = [...jobs]
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
        for (let job = queue.shift(); job; job = queue.shift()) await runJob(job)
    }))
    return jobs.length
}

async function periodicTick() {
    const now = Date.now()
    for (const task of periodic) {
        if (now < task.next) continue
        task.next = now + task.everyMs
        try {
            await task.run()
        } catch (error) {
            log.error("periodic task failed", { task: task.name, error })
        }
    }
}

async function main() {
    log.info("worker started", { periodic: periodic.map(task => task.name) })
    while (!stopping) {
        try {
            const ran = await jobsTick()
            await periodicTick()
            await writeFile(HEARTBEAT, new Date().toISOString()).catch(() => undefined)
            if (ran > 0) continue
        } catch (error) {
            log.error("worker loop error", { error })
        }
        await new Promise(resolve => setTimeout(resolve, 2000))
    }
    await disconnectDb()
    log.info("worker stopped")
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
        stopping = true
    })
}

main().catch(error => {
    log.error("worker crashed", { error })
    process.exit(1)
})
