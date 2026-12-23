import { randomBytes, randomUUID } from "node:crypto"
import type { ServerResponse } from "node:http"
import { pipeline } from "node:stream/promises"
import { getConfig } from "../config"
import { db } from "../db/prisma"
import { dbNow, isEligibleMember, shareMembers, type Tx, withTransaction } from "../db/transaction"
import { AppError } from "../errors"
import { type IdempotencyContext, ReceiptRaceError, recordReceipt, runIdempotent, requestDigest } from "../idempotency"
import { enqueueJob, jobKeys } from "../jobs"
import type { MemberPrincipal } from "../auth/principal"
import { mediaUrl } from "../members/dto"
import { log } from "../observability/logger"
import { pairAllowed } from "../policy"
import { BALANCE_WINDOW, credit, release, reserve, settle } from "../quota"
import { mediaStore } from "../storage/store"
import { processImage } from "./images"

// MediaService (MINGROVE section 6.3): bounded upload, decode outside any
// transaction, private storage, authorized delivery and idempotent cleanup.

export const STAGED_TTL_MS = 24 * 60 * 60 * 1000
const VARIANT_UPPER_BOUND = 2n * 2n * 1024n * 1024n

export interface StagedAssetDto {
    id: string
    smallUrl: string
    largeUrl: string
    width: number
    height: number
    purpose: "AVATAR" | "POST"
    state: "STAGED"
    expiresAt: string
}

export function mediaBuckets(ownerKey: string) {
    const config = getConfig()
    return {
        memberBytes: { scope: "member", subjectKey: ownerKey, metric: "media.bytes", windowStart: BALANCE_WINDOW.start, windowEnd: BALANCE_WINDOW.end, limit: BigInt(config.QUOTA_MEMBER_MEDIA_BYTES) },
        memberCount: { scope: "member", subjectKey: ownerKey, metric: "media.count", windowStart: BALANCE_WINDOW.start, windowEnd: BALANCE_WINDOW.end, limit: BigInt(config.QUOTA_MEMBER_MEDIA_COUNT) },
        storageBytes: { scope: "global", subjectKey: "environment", metric: "storage.bytes", windowStart: BALANCE_WINDOW.start, windowEnd: BALANCE_WINDOW.end, limit: BigInt(config.QUOTA_STORAGE_BYTES) }
    }
}

async function stagedDto(assetId: string): Promise<StagedAssetDto> {
    const asset = await db().mediaAsset.findUnique({
        where: { id: assetId },
        select: { id: true, purpose: true, state: true, stagedExpiresAt: true, variants: { select: { kind: true, width: true, height: true } } }
    })
    if (!asset || asset.state !== "STAGED") throw new AppError("NOT_FOUND")
    const large = asset.variants.find(variant => variant.kind === "LARGE")!
    return {
        id: asset.id, smallUrl: mediaUrl(asset.id, "small"), largeUrl: mediaUrl(asset.id, "large"),
        width: large.width, height: large.height, purpose: asset.purpose, state: "STAGED", expiresAt: asset.stagedExpiresAt.toISOString()
    }
}

export interface UploadInput {
    purpose: "AVATAR" | "POST"
    file: Buffer
    mimeType: string | null
}

export function uploadDigest(input: UploadInput) {
    return requestDigest({ purpose: input.purpose, sha256: requestDigest(input.file.toString("base64")).toString("hex") })
}

// Marks a failed or abandoned upload for cleanup and returns its reservation.
async function abandon(assetId: string, reservationId: string | null) {
    await withTransaction(async tx => {
        await tx.$executeRaw`UPDATE "MediaAsset" SET state = 'DELETE_PENDING', "updatedAt" = now() WHERE id = ${assetId}::uuid AND state IN ('UPLOADING', 'STAGED')`
        if (reservationId) await release(tx, reservationId)
        await enqueueJob(tx, { kind: "DELETE_MEDIA", assetId }, { dedupeKey: jobKeys.media(assetId), resourceKey: assetId })
    }).catch(error => log.error("media abandon failed", { assetId, error }))
}

export async function uploadImage(member: MemberPrincipal, input: UploadInput, idempotency: IdempotencyContext): Promise<{ status: number; data: StagedAssetDto }> {
    const ownerId = member.user.id
    const ownerKey = member.user.identityKey
    return runIdempotent(idempotency, {
        create: async context => {
            const assetId = randomUUID()
            const buckets = mediaBuckets(ownerKey)
            const reservationId = await withTransaction(async tx => {
                const owner = (await shareMembers(tx, [ownerId])).get(ownerId)
                if (!isEligibleMember(owner)) throw new AppError("ACCOUNT_RESTRICTED")
                const reservation = await reserve(tx, [
                    { ...buckets.memberBytes, units: VARIANT_UPPER_BOUND },
                    { ...buckets.memberCount, units: 1n },
                    { ...buckets.storageBytes, units: VARIANT_UPPER_BOUND }
                ])
                const now = await dbNow(tx)
                await tx.mediaAsset.create({
                    data: { id: assetId, ownerId, ownerIdentityKey: ownerKey, purpose: input.purpose, state: "UPLOADING", stagedExpiresAt: new Date(now.getTime() + STAGED_TTL_MS), createdAt: now }
                })
                return reservation
            })
            try {
                const variants = await processImage(input.file, input.purpose, input.mimeType)
                const keys = new Map(variants.map(variant => [variant.kind, `media/${assetId}/${randomBytes(12).toString("hex")}-${variant.kind.toLowerCase()}.webp`]))
                // Record the expected objects before writing them, so cleanup can find them.
                await withTransaction(tx => tx.mediaVariant.createMany({
                    data: variants.map(variant => ({
                        assetId, kind: variant.kind, objectKey: keys.get(variant.kind)!, mimeType: "image/webp",
                        byteSize: variant.data.length, width: variant.width, height: variant.height, checksum: variant.checksum
                    }))
                }))
                for (const variant of variants) await mediaStore().put(keys.get(variant.kind)!, variant.data, "image/webp")
                const bytes = BigInt(variants.reduce((sum, variant) => sum + variant.data.length, 0))
                await withTransaction(async tx => {
                    const owner = (await shareMembers(tx, [ownerId])).get(ownerId)
                    if (!isEligibleMember(owner)) throw new AppError("ACCOUNT_RESTRICTED")
                    const now = await dbNow(tx)
                    const updated = await tx.$executeRaw`
                        UPDATE "MediaAsset" SET state = 'STAGED', "updatedAt" = ${now} WHERE id = ${assetId}::uuid AND state = 'UPLOADING'`
                    if (updated !== 1) throw new AppError("CONFLICT")
                    await tx.mediaVariant.updateMany({ where: { assetId }, data: { confirmedAt: now } })
                    await settle(tx, reservationId, (reserved, _quotaId) => (reserved === 1n ? 1n : bytes < reserved ? bytes : reserved))
                    await recordReceipt(tx, context, `asset:${assetId}`, 201)
                })
            } catch (error) {
                await abandon(assetId, reservationId)
                if (error instanceof ReceiptRaceError) throw error
                throw error
            }
            return { status: 201, data: await stagedDto(assetId) }
        },
        replay: async receipt => ({ status: receipt.httpStatus, data: await stagedDto(String(receipt.resourceRef).split(":")[1]) })
    })
}

// --------------------------------------------------------------- delivery

interface DeliveryRow {
    assetId: string
    ownerId: number | null
    state: string
    objectKey: string
    byteSize: number
    checksum: Uint8Array
}

async function authorizeAsset(viewerId: number, row: DeliveryRow): Promise<boolean> {
    if (row.state === "STAGED") return row.ownerId === viewerId
    if (row.state !== "ATTACHED") return false
    const parents = await db().$queryRaw<{ ok: boolean }[]>`
        SELECT EXISTS (
            SELECT 1 FROM "User" u WHERE u."avatarAssetId" = ${row.assetId}::uuid AND (u.id = ${viewerId} OR ${pairAllowed(viewerId, "u")})
        ) OR EXISTS (
            SELECT 1 FROM "Post" p JOIN "User" u ON u.id = p."authorId"
            WHERE p."imageAssetId" = ${row.assetId}::uuid AND p.moderation = 'VISIBLE' AND (u.id = ${viewerId} OR ${pairAllowed(viewerId, "u")})
        ) AS ok`
    return parents[0]?.ok === true
}

export async function deliverMedia(member: MemberPrincipal, assetId: string, variant: "small" | "large", ifNoneMatch: string | undefined, res: ServerResponse): Promise<void> {
    const rows = await db().$queryRaw<DeliveryRow[]>`
        SELECT a.id::text AS "assetId", a."ownerId", a.state::text AS state, v."objectKey", v."byteSize", v.checksum
        FROM "MediaAsset" a JOIN "MediaVariant" v ON v."assetId" = a.id AND v.kind = ${variant === "small" ? "SMALL" : "LARGE"}::"VariantKind"
        WHERE a.id = ${assetId}::uuid AND v."confirmedAt" IS NOT NULL`
    const row = rows[0]
    if (!row || !(await authorizeAsset(member.user.id, row))) throw new AppError("NOT_FOUND")
    const etag = `"${Buffer.from(row.checksum).toString("hex")}"`
    res.setHeader("Cache-Control", "private, max-age=300, must-revalidate")
    res.setHeader("ETag", etag)
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin")
    if (ifNoneMatch && ifNoneMatch.split(",").map(value => value.trim().replace(/^W\//, "")).includes(etag)) {
        res.statusCode = 304
        res.end()
        return
    }
    const object = await mediaStore().get(row.objectKey)
    if (!object) {
        log.error("media object missing", { assetId })
        throw new AppError("NOT_FOUND")
    }
    res.statusCode = 200
    res.setHeader("Content-Type", "image/webp")
    res.setHeader("Content-Length", String(object.size || row.byteSize))
    await pipeline(object.stream, res)
}

// --------------------------------------------------------------- cleanup

// DELETE_MEDIA: removes the objects of an asset that is DELETE_PENDING and no
// longer referenced, gives the storage back and marks it DELETED. A missing
// object counts as already deleted.
export async function cleanupAsset(assetId: string): Promise<"deleted" | "skipped"> {
    const asset = await db().mediaAsset.findUnique({
        where: { id: assetId },
        select: { state: true, ownerIdentityKey: true, variants: { select: { objectKey: true, byteSize: true, confirmedAt: true } } }
    })
    if (!asset || asset.state !== "DELETE_PENDING") return "skipped"
    const referenced = await db().$queryRaw<{ used: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM "User" WHERE "avatarAssetId" = ${assetId}::uuid)
            OR EXISTS (SELECT 1 FROM "Post" WHERE "imageAssetId" = ${assetId}::uuid) AS used`
    if (referenced[0]?.used) return "skipped"
    for (const variant of asset.variants) await mediaStore().delete(variant.objectKey)
    await withTransaction(async tx => {
        const now = await dbNow(tx)
        const updated = await tx.$executeRaw`
            UPDATE "MediaAsset" SET state = 'DELETED', "removedAt" = ${now}, "updatedAt" = ${now} WHERE id = ${assetId}::uuid AND state = 'DELETE_PENDING'`
        if (updated !== 1) return
        const confirmedBytes = BigInt(asset.variants.filter(variant => variant.confirmedAt).reduce((sum, variant) => sum + variant.byteSize, 0))
        const wasCounted = asset.variants.some(variant => variant.confirmedAt)
        if (wasCounted) {
            const buckets = mediaBuckets(asset.ownerIdentityKey)
            await credit(tx, buckets.memberBytes, confirmedBytes)
            await credit(tx, buckets.memberCount, 1n)
            await credit(tx, buckets.storageBytes, confirmedBytes)
        }
    })
    return "deleted"
}

// Marks expired staged uploads for cleanup (part of the retention sweep).
export async function expireStagedMedia(tx: Tx): Promise<string[]> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "MediaAsset" SET state = 'DELETE_PENDING', "updatedAt" = now()
        WHERE id IN (SELECT id FROM "MediaAsset" WHERE state IN ('UPLOADING', 'STAGED') AND "stagedExpiresAt" < now() LIMIT 500 FOR UPDATE SKIP LOCKED)
        RETURNING id::text AS id`
    for (const row of rows) await enqueueJob(tx, { kind: "DELETE_MEDIA", assetId: row.id }, { dedupeKey: jobKeys.media(row.id), resourceKey: row.id })
    return rows.map(row => row.id)
}

// D-13 reconciliation: an ATTACHED asset with no parent should never exist.
export async function releaseOrphanedAttachments(tx: Tx): Promise<string[]> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "MediaAsset" a SET state = 'DELETE_PENDING', "updatedAt" = now()
        WHERE a.state = 'ATTACHED'
          AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."avatarAssetId" = a.id)
          AND NOT EXISTS (SELECT 1 FROM "Post" p WHERE p."imageAssetId" = a.id)
        RETURNING a.id::text AS id`
    if (rows.length) log.error("ALERT: attached media without a parent released", { count: rows.length })
    for (const row of rows) await enqueueJob(tx, { kind: "DELETE_MEDIA", assetId: row.id }, { dedupeKey: jobKeys.media(row.id), resourceKey: row.id })
    return rows.map(row => row.id)
}
