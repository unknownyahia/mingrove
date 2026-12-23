import type { Tx } from "../db/transaction"
import { enqueueJob, jobKeys } from "../jobs"

// The ordered account purge (D-13; MINGROVE section 6.6), with the member row
// already locked FOR UPDATE by the caller:
//   1. delete the member's posts (the trigger releases their images);
//   2. clear the avatar (the trigger releases it);
//   3. mark uploading and staged assets DELETE_PENDING;
//   4. delete the User row (cascades remove comments, likes, follows, blocks,
//      mutes, sessions, tokens and MFA records).
// The database rejects a purge that skips step 2 (media_requires_live_owner).
// Returns the released assets and exports, whose objects the worker removes.
export async function purgeAccount(tx: Tx, userId: number): Promise<{ assets: string[]; exports: string[] }> {
    const released = await tx.$queryRaw<{ id: string }[]>`
        SELECT DISTINCT a.id::text AS id FROM "MediaAsset" a
        WHERE a."ownerId" = ${userId} AND a.state IN ('UPLOADING', 'STAGED', 'ATTACHED', 'DELETE_PENDING')`
    await tx.$executeRaw`DELETE FROM "Post" WHERE "authorId" = ${userId}`
    await tx.$executeRaw`UPDATE "User" SET "avatarAssetId" = NULL WHERE id = ${userId}`
    await tx.$executeRaw`
        UPDATE "MediaAsset" SET state = 'DELETE_PENDING', "updatedAt" = now()
        WHERE "ownerId" = ${userId} AND state IN ('UPLOADING', 'STAGED')`
    const exports = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "AccountExport" SET state = 'CANCELED', "updatedAt" = now()
        WHERE "ownerId" = ${userId} AND state IN ('QUEUED', 'RUNNING', 'READY')
        RETURNING id::text AS id`
    const otherExports = await tx.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM "AccountExport" WHERE "ownerId" = ${userId} AND "objectKey" IS NOT NULL`
    // Deleting the User row clears AccountDeletion.userId, which a REQUESTED
    // row may not lack (deletion_state_dates): advance open requests first.
    const deletions = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "AccountDeletion" SET state = 'PURGING', "purgeStartedAt" = now(), "updatedAt" = now()
        WHERE "userId" = ${userId} AND state = 'REQUESTED' RETURNING id::text AS id`
    await tx.$executeRaw`DELETE FROM "User" WHERE id = ${userId}`
    for (const { id } of deletions) {
        await tx.$executeRaw`UPDATE "AccountDeletion" SET state = 'COMPLETED', "completedAt" = now(), "updatedAt" = now() WHERE id = ${id}::uuid`
    }
    for (const { id } of released) await enqueueJob(tx, { kind: "DELETE_MEDIA", assetId: id }, { dedupeKey: jobKeys.media(id), resourceKey: id })
    const exportIds = [...new Set([...exports, ...otherExports].map(row => row.id))]
    return { assets: released.map(row => row.id), exports: exportIds }
}
