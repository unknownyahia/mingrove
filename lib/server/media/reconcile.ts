import { db } from "../db/prisma"
import { withTransaction } from "../db/transaction"
import { log } from "../observability/logger"
import { mediaStore } from "../storage/store"

// After a restore (runbook step 5): detach assets whose objects are missing
// and delete bucket objects the database does not know.
export async function reconcileMedia(options: { dryRun?: boolean } = {}) {
    const store = mediaStore()
    const keys = new Set(await store.list("media/"))
    const variants = await db().mediaVariant.findMany({ select: { assetId: true, objectKey: true, asset: { select: { state: true } } } })
    const known = new Set(variants.map(variant => variant.objectKey))
    const missingAssets = new Set(variants.filter(variant => ["ATTACHED", "STAGED"].includes(variant.asset.state) && !keys.has(variant.objectKey)).map(variant => variant.assetId))
    const orphans = [...keys].filter(key => !known.has(key))
    if (!options.dryRun) {
        for (const assetId of missingAssets) {
            await withTransaction(async tx => {
                await tx.$executeRaw`UPDATE "User" SET "avatarAssetId" = NULL, "updatedAt" = now() WHERE "avatarAssetId" = ${assetId}::uuid`
                await tx.$executeRaw`UPDATE "Post" SET "imageAssetId" = NULL, "imageAltText" = NULL, "updatedAt" = now() WHERE "imageAssetId" = ${assetId}::uuid`
                await tx.$executeRaw`UPDATE "MediaAsset" SET state = 'DELETE_PENDING', "updatedAt" = now() WHERE id = ${assetId}::uuid AND state IN ('ATTACHED', 'STAGED', 'UPLOADING')`
            })
        }
        for (const key of orphans) await store.delete(key)
    }
    log.info("media reconcile", { missingAssets: missingAssets.size, orphanObjects: orphans.length, dryRun: Boolean(options.dryRun) })
    return { detached: missingAssets.size, deletedObjects: orphans.length }
}
