import { finalizeDeletion, generateExport } from "../account/jobs"
import { cleanupAsset } from "../media/service"
import { runJournalShipping, runRetentionSweep, runStatisticsRefresh } from "./periodic"
import { handleSendEmail } from "./email"
import { PermanentJobError, registerJobHandler } from "./runner"

// Registers every job handler. The worker and tests import this module once.
let registered = false

export function registerAllJobHandlers() {
    if (registered) return
    registered = true
    registerJobHandler("SEND_EMAIL", handleSendEmail)
    registerJobHandler("DELETE_MEDIA", async job => {
        const assetId = (job.payload as { assetId?: string } | null)?.assetId
        if (!assetId) throw new PermanentJobError("BAD_PAYLOAD")
        await cleanupAsset(assetId)
    })
    registerJobHandler("GENERATE_EXPORT", async job => {
        const exportId = (job.payload as { exportId?: string } | null)?.exportId
        if (!exportId) throw new PermanentJobError("BAD_PAYLOAD")
        await generateExport(exportId)
    })
    registerJobHandler("FINALIZE_DELETION", async job => {
        const deletionId = (job.payload as { deletionId?: string } | null)?.deletionId
        if (!deletionId) throw new PermanentJobError("BAD_PAYLOAD")
        await finalizeDeletion(deletionId)
    })
    // Periodic tasks can also be queued on demand (operations runbooks).
    registerJobHandler("SHIP_PRIVACY_JOURNAL", async () => {
        await runJournalShipping()
    })
    registerJobHandler("REFRESH_STATISTICS", async () => {
        await runStatisticsRefresh()
    })
    registerJobHandler("RETENTION_SWEEP", async () => {
        await runRetentionSweep()
    })
}
