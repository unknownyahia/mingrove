import { createHash, randomBytes } from "node:crypto"
import { createWriteStream } from "node:fs"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { pipeline } from "node:stream/promises"
import yazl from "yazl"
import { getConfig } from "../config"
import { db, Prisma } from "../db/prisma"
import { dbNow, lockMembers, withTransaction } from "../db/transaction"
import { enqueueJob, jobKeys } from "../jobs"
import { log } from "../observability/logger"
import { appendJournal, journalScope } from "../privacyJournal"
import { BALANCE_WINDOW, credit, release, reserve, settle } from "../quota"
import { recordActivity } from "../social/events"
import { mediaStore } from "../storage/store"
import { purgeAccount } from "./purge"

// Worker jobs for the account lifecycle (MINGROVE section 6.6): export
// generation (D-14) and the purge after the deletion grace period (D-13).

const EXPORT_TTL_MS = 24 * 60 * 60 * 1000

function storageBucket() {
    const config = getConfig()
    return { scope: "global", subjectKey: "environment", metric: "storage.bytes", windowStart: BALANCE_WINDOW.start, windowEnd: BALANCE_WINDOW.end, limit: BigInt(config.QUOTA_STORAGE_BYTES) }
}

interface ExportFile {
    path: string
    mediaType: "application/json" | "image/webp"
    schema?: string
    data: Buffer
    records?: number
}

function json(pathName: string, schema: string, value: unknown, records?: number): ExportFile {
    return { path: pathName, mediaType: "application/json", schema, data: Buffer.from(JSON.stringify(value, null, 2) + "\n"), records }
}

async function collect(userId: number) {
    // One consistent snapshot for every file of the archive.
    return db().$transaction(async tx => {
        const user = await tx.user.findUniqueOrThrow({
            where: { id: userId },
            select: { id: true, username: true, displayName: true, email: true, bio: true, role: true, createdAt: true, avatarAssetId: true }
        })
        const posts = await tx.post.findMany({
            where: { authorId: userId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { id: true, content: true, createdAt: true, editedAt: true, moderation: true, imageAssetId: true, imageAltText: true }
        })
        const comments = await tx.comment.findMany({ where: { authorId: userId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, postId: true, content: true, createdAt: true } })
        const likes = await tx.like.findMany({ where: { userId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { postId: true, createdAt: true } })
        const member = { select: { id: true, username: true } }
        const following = await tx.follow.findMany({ where: { followerId: userId }, orderBy: { createdAt: "asc" }, select: { createdAt: true, following: member } })
        const followers = await tx.follow.findMany({ where: { followingId: userId }, orderBy: { createdAt: "asc" }, select: { createdAt: true, follower: member } })
        const blocks = await tx.block.findMany({ where: { blockerId: userId }, orderBy: { createdAt: "asc" }, select: { createdAt: true, blocked: member } })
        const mutes = await tx.mute.findMany({ where: { muterId: userId }, orderBy: { createdAt: "asc" }, select: { createdAt: true, muted: member } })
        const bookmarks = await tx.bookmark.findMany({ where: { userId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { postId: true, createdAt: true } })
        const preferences = await tx.notificationPreference.findUnique({ where: { userId }, select: { likes: true, comments: true, follows: true, pauseAll: true } })
        const assetIds = [user.avatarAssetId, ...posts.map(post => post.imageAssetId)].filter((id): id is string => Boolean(id))
        const variants = assetIds.length ? await tx.mediaVariant.findMany({
            where: { assetId: { in: assetIds }, confirmedAt: { not: null }, asset: { state: "ATTACHED", ownerId: userId } },
            select: { assetId: true, kind: true, objectKey: true }
        }) : []
        return { user, posts, comments, likes, following, followers, blocks, mutes, bookmarks, preferences, variants }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 60_000 })
}

function mediaPaths(assetId: string) {
    return { small: `media/${assetId}-small.webp`, large: `media/${assetId}-large.webp` }
}

export async function generateExport(exportId: string): Promise<void> {
    const config = getConfig()
    const claimed = await withTransaction(async tx => {
        const rows = await tx.$queryRaw<Array<{ ownerId: number | null; state: string; requestAuthVersion: number }>>`
            SELECT "ownerId", state::text AS state, "requestAuthVersion" FROM "AccountExport" WHERE id = ${exportId}::uuid`
        const row = rows[0]
        if (!row || !row.ownerId || (row.state !== "QUEUED" && row.state !== "RUNNING")) return null
        const owner = (await lockMembers(tx, [row.ownerId])).get(row.ownerId)
        const locked = await tx.$queryRaw<Array<{ state: string }>>`SELECT state::text AS state FROM "AccountExport" WHERE id = ${exportId}::uuid FOR UPDATE`
        if (!owner || !locked[0] || (locked[0].state !== "QUEUED" && locked[0].state !== "RUNNING")) return null
        if (owner.authVersion !== row.requestAuthVersion) {
            await tx.$executeRaw`UPDATE "AccountExport" SET state = 'CANCELED', "updatedAt" = now() WHERE id = ${exportId}::uuid`
            return null
        }
        await tx.$executeRaw`UPDATE "AccountExport" SET state = 'RUNNING', "updatedAt" = now() WHERE id = ${exportId}::uuid`
        const reservationId = await reserve(tx, [{ ...storageBucket(), units: BigInt(config.EXPORT_MAX_BYTES) }])
        return { ownerId: row.ownerId, authVersion: owner.authVersion, reservationId }
    })
    if (!claimed) return
    const directory = await mkdtemp(path.join(os.tmpdir(), "mingrove-export-"))
    try {
        const data = await collect(claimed.ownerId)
        const imageFile = (assetId: string | null) => (assetId && data.variants.some(variant => variant.assetId === assetId) ? mediaPaths(assetId) : null)
        const files: ExportFile[] = [
            json("account.json", "account", {
                id: data.user.id, username: data.user.username, displayName: data.user.displayName, email: data.user.email,
                bio: data.user.bio, role: data.user.role, createdAt: data.user.createdAt.toISOString(), avatar: imageFile(data.user.avatarAssetId)
            }),
            json("posts.json", "posts", data.posts.map(post => ({
                id: post.id, content: post.content, createdAt: post.createdAt.toISOString(), editedAt: post.editedAt?.toISOString() ?? null,
                moderation: post.moderation,
                image: post.imageAssetId && imageFile(post.imageAssetId) ? { files: imageFile(post.imageAssetId), altText: post.imageAltText ?? "" } : null
            })), data.posts.length),
            json("comments.json", "comments", data.comments.map(comment => ({ ...comment, createdAt: comment.createdAt.toISOString() })), data.comments.length),
            json("likes.json", "likes", data.likes.map(like => ({ ...like, createdAt: like.createdAt.toISOString() })), data.likes.length),
            json("relationships.json", "relationships", {
                following: data.following.map(row => ({ member: row.following, since: row.createdAt.toISOString() })),
                followers: data.followers.map(row => ({ member: row.follower, since: row.createdAt.toISOString() })),
                blocks: data.blocks.map(row => ({ member: row.blocked, since: row.createdAt.toISOString() })),
                mutes: data.mutes.map(row => ({ member: row.muted, since: row.createdAt.toISOString() }))
            }, data.following.length + data.followers.length + data.blocks.length + data.mutes.length),
            json("bookmarks.json", "bookmarks", data.bookmarks.map(row => ({ ...row, createdAt: row.createdAt.toISOString() })), data.bookmarks.length),
            json("notification-preferences.json", "notificationPreferences", data.preferences ?? { likes: true, comments: true, follows: true, pauseAll: false })
        ]
        for (const variant of data.variants) {
            const body = await mediaStore().getBuffer(variant.objectKey)
            if (!body) continue
            const paths = mediaPaths(variant.assetId)
            files.push({ path: variant.kind === "SMALL" ? paths.small : paths.large, mediaType: "image/webp", data: body })
        }
        const manifest = {
            format: "mingrove-export",
            formatVersion: 1,
            release: "V2",
            generatedAt: new Date().toISOString(),
            account: { id: data.user.id, username: data.user.username },
            files: files.map(file => ({
                path: file.path, mediaType: file.mediaType, ...(file.schema ? { schema: file.schema } : {}),
                bytes: file.data.length, sha256: createHash("sha256").update(file.data).digest("hex"),
                ...(file.records !== undefined ? { records: file.records } : {})
            }))
        }
        const zip = new yazl.ZipFile()
        const mtime = new Date(manifest.generatedAt)
        zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2) + "\n"), "manifest.json", { mtime })
        for (const file of files) zip.addBuffer(file.data, file.path, { mtime, compress: file.mediaType === "application/json" })
        zip.end()
        const target = path.join(directory, "export.zip")
        await pipeline(zip.outputStream, createWriteStream(target))
        const size = (await stat(target)).size
        if (size > config.EXPORT_MAX_BYTES) {
            await withTransaction(async tx => {
                await tx.$executeRaw`UPDATE "AccountExport" SET state = 'FAILED', "errorCode" = 'EXPORT_TOO_LARGE', "updatedAt" = now() WHERE id = ${exportId}::uuid AND state = 'RUNNING'`
                await release(tx, claimed.reservationId)
            })
            return
        }
        const body = await readFile(target)
        const checksum = createHash("sha256").update(body).digest()
        const objectKey = `exports/${exportId}/${randomBytes(12).toString("hex")}.zip`
        await mediaStore().put(objectKey, body, "application/zip")
        const published = await withTransaction(async tx => {
            const owner = (await lockMembers(tx, [claimed.ownerId])).get(claimed.ownerId)
            const rows = await tx.$queryRaw<Array<{ state: string }>>`SELECT state::text AS state FROM "AccountExport" WHERE id = ${exportId}::uuid FOR UPDATE`
            if (!owner || owner.authVersion !== claimed.authVersion || rows[0]?.state !== "RUNNING") {
                await release(tx, claimed.reservationId)
                return false
            }
            const now = await dbNow(tx)
            await tx.accountExport.update({
                where: { id: exportId },
                data: { state: "READY", objectKey, byteSize: size, checksum, readyAt: now, expiresAt: new Date(now.getTime() + EXPORT_TTL_MS) }
            })
            await settle(tx, claimed.reservationId, BigInt(size))
            await enqueueJob(tx, { kind: "SEND_EMAIL", userId: claimed.ownerId, purpose: "EXPORT_READY" }, { dedupeKey: jobKeys.email("EXPORT_READY", claimed.ownerId) })
            return true
        })
        if (!published) await mediaStore().delete(objectKey)
    } catch (error) {
        await withTransaction(tx => release(tx, claimed.reservationId)).catch(() => undefined)
        await db().$executeRaw`UPDATE "AccountExport" SET state = 'QUEUED', "updatedAt" = now() WHERE id = ${exportId}::uuid AND state = 'RUNNING'`
        throw error
    } finally {
        await rm(directory, { recursive: true, force: true })
    }
}

// Removes the archive object of an export that is no longer available and
// returns its storage to the environment quota.
export async function removeExportObject(exportId: string): Promise<void> {
    const found = await db().accountExport.findUnique({ where: { id: exportId }, select: { objectKey: true, byteSize: true, state: true } })
    if (!found?.objectKey || found.state === "READY") return
    await mediaStore().delete(found.objectKey)
    await withTransaction(async tx => {
        const updated = await tx.$executeRaw`UPDATE "AccountExport" SET "objectKey" = NULL, "updatedAt" = now() WHERE id = ${exportId}::uuid AND "objectKey" = ${found.objectKey}`
        if (updated && found.byteSize) await credit(tx, storageBucket(), BigInt(found.byteSize))
    })
}

export async function finalizeDeletion(deletionId: string): Promise<void> {
    const preview = await db().accountDeletion.findUnique({ where: { id: deletionId }, select: { userId: true, state: true } })
    if (!preview || preview.state !== "REQUESTED" || !preview.userId) return
    const userId = preview.userId
    const removed = await withTransaction(async tx => {
        const user = (await lockMembers(tx, [userId])).get(userId)
        const rows = await tx.$queryRaw<Array<{ state: string; graceEndsAt: Date; userIdentityKey: string }>>`
            SELECT state::text AS state, "graceEndsAt", "userIdentityKey"::text AS "userIdentityKey" FROM "AccountDeletion" WHERE id = ${deletionId}::uuid FOR UPDATE`
        const deletion = rows[0]
        const now = await dbNow(tx)
        if (!user || !deletion || deletion.state !== "REQUESTED" || user.lifecycle !== "DELETION_PENDING") return null
        if (deletion.graceEndsAt > now) throw Object.assign(new Error("Deletion not due yet"), { code: "NOT_DUE" })
        await recordActivity(tx, "ACCOUNT_DELETED", {})
        // The purge also completes this deletion record.
        const released = await purgeAccount(tx, userId)
        await appendJournal(tx, journalScope.account(deletion.userIdentityKey), "ACCOUNT_STATE", {
            lifecycle: "DELETION_PENDING", moderation: user.moderation as "CLEAR", role: user.role as "MEMBER", purged: true, by: "system"
        })
        return released
    })
    if (!removed) return
    for (const exportId of removed.exports) {
        await removeExportObject(exportId).catch(error => log.warn("export cleanup deferred to the sweep", { exportId, error }))
    }
}
