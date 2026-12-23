import { createHash, randomBytes } from "node:crypto"
import { getConfig } from "../config"
import { db } from "../db/prisma"
import { ADVISORY, tryAdvisoryXactLock, type Tx, withTransaction } from "../db/transaction"
import { hashPassword } from "../auth/password"
import { purgeAccount } from "../account/purge"
import { log } from "../observability/logger"
import { journalStore, type ObjectStore } from "../storage/store"

// Privacy journal shipping and restore reconciliation (D-10, D-11; MINGROVE
// section 6.5), ported from design/validation/scripts/lib/privacy-journal.mjs.

export const SEGMENT_FORMAT = "mingrove-privacy-journal/1"
const MAX_ENTRIES = 1000
const RETENTION_DAYS = 40

interface EntryRow {
    seq: bigint
    scopeKey: string
    kind: string
    payload: unknown
    createdAt: Date
}

function sha256(text: string): Buffer {
    return createHash("sha256").update(text, "utf8").digest()
}

// Deterministic NDJSON: a header line, then one line per entry in seq order.
export function segmentBody(entries: EntryRow[], prevSha256: Uint8Array | null): string {
    const sorted = [...entries].sort((x, y) => (BigInt(x.seq) < BigInt(y.seq) ? -1 : 1))
    const header = {
        format: SEGMENT_FORMAT,
        prevSha256: prevSha256 ? Buffer.from(prevSha256).toString("hex") : null,
        minSeq: String(sorted[0].seq),
        maxSeq: String(sorted[sorted.length - 1].seq),
        entryCount: sorted.length
    }
    const lines = sorted.map(entry => JSON.stringify({
        seq: String(entry.seq),
        scope: entry.scopeKey,
        kind: entry.kind,
        payload: entry.payload,
        at: new Date(entry.createdAt).toISOString()
    }))
    return [JSON.stringify(header), ...lines].join("\n") + "\n"
}

export interface ParsedSegment {
    key: string
    header: { format: string; prevSha256: string | null; minSeq: string; maxSeq: string; entryCount: number }
    entries: Array<{ seq: bigint; scopeKey: string; kind: string; payload: Record<string, unknown>; createdAt: string }>
    sha256: Buffer
}

export function parseSegment(key: string, body: string): ParsedSegment {
    const [headerLine, ...rest] = body.trimEnd().split("\n")
    const header = JSON.parse(headerLine)
    if (header.format !== SEGMENT_FORMAT) throw new Error("Unknown segment format")
    const entries = rest.map(line => {
        const value = JSON.parse(line)
        return { seq: BigInt(value.seq), scopeKey: value.scope, kind: value.kind, payload: value.payload, createdAt: value.at }
    })
    if (entries.length !== header.entryCount) throw new Error("Segment entry count mismatch")
    return { key, header, entries, sha256: sha256(body) }
}

function objectKeyFor(minSeq: bigint, digest: Buffer) {
    return `privacy-journal/${String(minSeq).padStart(20, "0")}-${digest.toString("hex").slice(0, 16)}.ndjson`
}

async function entriesOf(tx: Tx, segmentId: bigint): Promise<EntryRow[]> {
    return tx.$queryRaw<EntryRow[]>`
        SELECT seq, "scopeKey", kind::text AS kind, payload, "createdAt" FROM "PrivacyJournal" WHERE "segmentId" = ${segmentId} ORDER BY seq`
}

// One shipper run: finish a pending upload, or allocate and upload the next
// segment. A failed upload is retried later with byte-identical content.
export async function shipSegment(store: ObjectStore = journalStore(), options: { maxEntries?: number } = {}) {
    const allocated = await withTransaction(async tx => {
        if (!(await tryAdvisoryXactLock(tx, ADVISORY.privacyJournalShipper))) return null
        const pending = await tx.$queryRaw<Array<{ id: bigint; objectKey: string; sha256: Uint8Array; prevSha256: Uint8Array | null }>>`
            SELECT id, "objectKey", sha256, "prevSha256" FROM "JournalSegment" WHERE "uploadedAt" IS NULL ORDER BY id LIMIT 1`
        if (pending[0]) {
            const segment = pending[0]
            return { ...segment, body: segmentBody(await entriesOf(tx, segment.id), segment.prevSha256) }
        }
        const rows = await tx.$queryRaw<EntryRow[]>`
            SELECT seq, "scopeKey", kind::text AS kind, payload, "createdAt" FROM "PrivacyJournal"
            WHERE "segmentId" IS NULL ORDER BY seq LIMIT ${options.maxEntries ?? MAX_ENTRIES} FOR UPDATE`
        if (!rows.length) return null
        const head = await tx.$queryRaw<{ sha256: Uint8Array }[]>`SELECT sha256 FROM "JournalSegment" ORDER BY id DESC LIMIT 1`
        const prevSha256 = head[0]?.sha256 ?? null
        const body = segmentBody(rows, prevSha256)
        const digest = sha256(body)
        const objectKey = objectKeyFor(BigInt(rows[0].seq), digest)
        const inserted = await tx.$queryRaw<{ id: bigint }[]>`
            INSERT INTO "JournalSegment" ("objectKey", "entryCount", "minSeq", "maxSeq", sha256, "prevSha256")
            VALUES (${objectKey}, ${rows.length}, ${rows[0].seq}, ${rows[rows.length - 1].seq}, ${digest}, ${prevSha256 ? Buffer.from(prevSha256) : null})
            RETURNING id`
        await tx.$executeRaw`UPDATE "PrivacyJournal" SET "segmentId" = ${inserted[0].id} WHERE seq = ANY(${rows.map(row => row.seq)}::bigint[])`
        return { id: inserted[0].id, objectKey, sha256: digest, prevSha256, body }
    })
    if (!allocated) return null
    // Write-once retention, unless the bucket is a local one without object lock.
    const retention = getConfig().JOURNAL_OBJECT_LOCK ? { retainUntil: new Date(Date.now() + RETENTION_DAYS * 86_400_000) } : {}
    await store.put(allocated.objectKey, Buffer.from(allocated.body, "utf8"), "application/x-ndjson", retention)
    await db().$executeRaw`UPDATE "JournalSegment" SET "uploadedAt" = now() WHERE id = ${allocated.id} AND "uploadedAt" IS NULL`
    return { id: allocated.id, objectKey: allocated.objectKey, entries: allocated.body.split("\n").length - 2 }
}

// Ships everything outstanding (bounded).
export async function shipAll(store: ObjectStore = journalStore(), maxSegments = 20) {
    let shipped = 0
    for (let i = 0; i < maxSegments; i++) {
        if (!(await shipSegment(store))) break
        shipped++
    }
    return shipped
}

export async function journalLagSeconds(): Promise<number> {
    const rows = await db().$queryRaw<{ lag: number | null }[]>`
        SELECT EXTRACT(EPOCH FROM (now() - min("createdAt")))::float AS lag FROM "PrivacyJournal" WHERE "segmentId" IS NULL`
    return rows[0]?.lag ?? 0
}

// Loads every stored segment, checks each hash and links them into one chain.
export async function verifyChain(store: ObjectStore = journalStore()): Promise<ParsedSegment[]> {
    const segments: ParsedSegment[] = []
    for (const key of await store.list("privacy-journal/")) {
        const body = await store.getBuffer(key)
        if (!body) throw new Error(`Segment ${key} could not be read`)
        const segment = parseSegment(key, body.toString("utf8"))
        // The object key carries the first 16 hex digits of the body hash, so an
        // altered body is detected even for the newest segment.
        const named = /-([0-9a-f]{16})\.ndjson$/.exec(key)?.[1]
        if (named !== segment.sha256.toString("hex").slice(0, 16)) throw new Error(`Journal segment ${key} does not match its recorded hash`)
        segments.push(segment)
    }
    const hashes = new Set(segments.map(segment => segment.sha256.toString("hex")))
    const byPrev = new Map<string, ParsedSegment>()
    const starts: ParsedSegment[] = []
    for (const segment of segments) {
        const prev = segment.header.prevSha256
        if (prev && hashes.has(prev)) {
            if (byPrev.has(prev)) throw new Error(`Journal fork after ${prev}`)
            byPrev.set(prev, segment)
        } else {
            starts.push(segment)
        }
    }
    if (segments.length && starts.length !== 1) throw new Error(`Journal chain broken: ${starts.length} unlinked segments`)
    const chain: ParsedSegment[] = []
    for (let next: ParsedSegment | undefined = starts[0]; next; next = byPrev.get(next.sha256.toString("hex"))) chain.push(next)
    if (chain.length !== segments.length) throw new Error("Journal chain broken: unreachable segments")
    return chain
}

// Restore reconciliation (runbook in docs/operations/restore.md). Run with the
// web and worker stopped, against the database restored to the recovery point.
export async function reconcile(store: ObjectStore = journalStore()) {
    const chain = await verifyChain(store)
    return withTransaction(async tx => {
        const head = await tx.$queryRaw<{ sha256: Uint8Array }[]>`SELECT sha256 FROM "JournalSegment" WHERE "uploadedAt" IS NOT NULL ORDER BY id DESC LIMIT 1`
        let start = 0
        if (head[0]) {
            start = chain.findIndex(segment => segment.sha256.equals(Buffer.from(head[0].sha256))) + 1
            if (start === 0) throw new Error("The restored database's newest segment is not in the stored chain")
        }
        const imported: ParsedSegment["entries"] = []
        for (const segment of chain.slice(start)) {
            const known = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM "JournalSegment" WHERE sha256 = ${segment.sha256}`
            let segmentId: bigint
            if (known[0]) {
                segmentId = known[0].id
                await tx.$executeRaw`UPDATE "JournalSegment" SET "uploadedAt" = coalesce("uploadedAt", now()) WHERE id = ${segmentId}`
            } else {
                const prev = segment.header.prevSha256 ? Buffer.from(segment.header.prevSha256, "hex") : null
                const row = await tx.$queryRaw<{ id: bigint }[]>`
                    INSERT INTO "JournalSegment" ("objectKey", "entryCount", "minSeq", "maxSeq", sha256, "prevSha256", "uploadedAt")
                    VALUES (${segment.key}, ${segment.header.entryCount}, ${BigInt(segment.header.minSeq)}, ${BigInt(segment.header.maxSeq)}, ${segment.sha256}, ${prev}, now())
                    RETURNING id`
                segmentId = row[0].id
            }
            for (const entry of segment.entries) {
                const existing = await tx.$queryRaw<Array<{ scopeKey: string; kind: string; payload: unknown }>>`
                    SELECT "scopeKey", kind::text AS kind, payload FROM "PrivacyJournal" WHERE seq = ${entry.seq}`
                if (existing[0]) {
                    const row = existing[0]
                    if (row.scopeKey !== entry.scopeKey || row.kind !== entry.kind || JSON.stringify(row.payload) !== JSON.stringify(entry.payload)) {
                        throw new Error(`Journal entry ${entry.seq} differs from the stored segment`)
                    }
                    await tx.$executeRaw`UPDATE "PrivacyJournal" SET "segmentId" = ${segmentId} WHERE seq = ${entry.seq}`
                } else {
                    await tx.$executeRaw`
                        INSERT INTO "PrivacyJournal" (seq, "scopeKey", kind, payload, "createdAt", "segmentId")
                        VALUES (${entry.seq}, ${entry.scopeKey}, ${entry.kind}::"PrivacyKind", ${JSON.stringify(entry.payload)}::jsonb, ${new Date(entry.createdAt)}, ${segmentId})`
                    imported.push(entry)
                }
            }
        }
        const latest = new Map<string, ParsedSegment["entries"][number]>()
        for (const entry of imported) {
            const current = latest.get(entry.scopeKey)
            if (!current || entry.seq > current.seq) latest.set(entry.scopeKey, entry)
        }
        for (const entry of [...latest.values()].sort((x, y) => (x.seq < y.seq ? -1 : 1))) await applyEntry(tx, entry)
        const revoked = await tx.$executeRaw`UPDATE "Session" SET "revokedAt" = now() WHERE "revokedAt" IS NULL`
        await tx.$executeRaw`UPDATE "AccountToken" SET "invalidatedAt" = now() WHERE "consumedAt" IS NULL AND "invalidatedAt" IS NULL`
        await tx.$executeRaw`UPDATE "AuthChallenge" SET "consumedAt" = now() WHERE "consumedAt" IS NULL`
        await tx.$executeRaw`SELECT setval(pg_get_serial_sequence('"PrivacyJournal"', 'seq'), GREATEST((SELECT max(seq) FROM "PrivacyJournal"), 1))`
        await tx.$executeRaw`SELECT setval(pg_get_serial_sequence('"JournalSegment"', 'id'), GREATEST((SELECT max(id) FROM "JournalSegment"), 1))`
        log.info("privacy reconcile", { segments: chain.length, imported: imported.length, replayed: latest.size })
        return { segments: chain.length, imported: imported.length, replayedScopes: latest.size, sessionsRevoked: revoked }
    }, { statementTimeoutMs: 120_000, timeoutMs: 300_000 })
}

async function memberByKey(tx: Tx, identityKey: string, mode: "UPDATE" | "SHARE" = "UPDATE") {
    const rows = mode === "UPDATE"
        ? await tx.$queryRaw<Array<{ id: number; lifecycle: string; moderation: string; role: string }>>`
            SELECT id, lifecycle::text AS lifecycle, moderation::text AS moderation, role::text AS role FROM "User" WHERE "identityKey" = ${identityKey}::uuid FOR UPDATE`
        : await tx.$queryRaw<Array<{ id: number; lifecycle: string; moderation: string; role: string }>>`
            SELECT id, lifecycle::text AS lifecycle, moderation::text AS moderation, role::text AS role FROM "User" WHERE "identityKey" = ${identityKey}::uuid FOR SHARE`
    return rows[0] ?? null
}

export async function applyEntry(tx: Tx, entry: { scopeKey: string; kind: string; payload: Record<string, unknown> }) {
    const [kind, ...keys] = entry.scopeKey.split(":")
    const payload = entry.payload
    switch (entry.kind) {
        case "ACCOUNT_STATE": {
            const member = await memberByKey(tx, keys[0])
            if (!member) return
            if (payload.purged) {
                await purgeAccount(tx, member.id)
                return
            }
            // Restrictions always apply; a relaxation only reverses a restriction
            // that the restored row still carries.
            let lifecycle = member.lifecycle
            if (payload.lifecycle === "DEACTIVATED" || payload.lifecycle === "DELETION_PENDING") lifecycle = String(payload.lifecycle)
            else if (payload.lifecycle === "ACTIVE" && (member.lifecycle === "DEACTIVATED" || member.lifecycle === "DELETION_PENDING")) lifecycle = "ACTIVE"
            const moderation = String(payload.moderation ?? member.moderation)
            const role = String(payload.role ?? member.role)
            await tx.$executeRaw`
                UPDATE "User" SET lifecycle = ${lifecycle}::"AccountLifecycle", moderation = ${moderation}::"AccountModeration", role = ${role}::"Role",
                  "suspendedAt" = CASE WHEN ${moderation}::"AccountModeration" = 'SUSPENDED' THEN coalesce("suspendedAt", now()) ELSE NULL END,
                  "deactivatedAt" = CASE WHEN ${lifecycle}::"AccountLifecycle" = 'DEACTIVATED' THEN coalesce("deactivatedAt", now()) ELSE NULL END,
                  "authVersion" = "authVersion" + 1, "updatedAt" = now()
                WHERE id = ${member.id}`
            return
        }
        case "CREDENTIALS_CHANGED": {
            const member = await memberByKey(tx, keys[0])
            if (!member) return
            const unusable = await hashPassword(randomBytes(32).toString("base64url"))
            await tx.$executeRaw`UPDATE "User" SET "passwordHash" = ${unusable}, "authVersion" = "authVersion" + 1, "updatedAt" = now() WHERE id = ${member.id}`
            await tx.$executeRaw`UPDATE "MfaEnrollment" SET state = 'REVOKED', "revokedAt" = now(), "pendingExpiresAt" = NULL WHERE "userId" = ${member.id} AND state <> 'REVOKED'`
            await tx.$executeRaw`UPDATE "RecoveryCode" SET "consumedAt" = now() WHERE "consumedAt" IS NULL AND "enrollmentId" IN (SELECT id FROM "MfaEnrollment" WHERE "userId" = ${member.id})`
            return
        }
        case "PROFILE_CHANGED": {
            const member = await memberByKey(tx, keys[0])
            if (!member) return
            const fields = new Set((payload.fields as string[] | undefined) ?? [])
            if (fields.has("username")) await tx.$executeRaw`UPDATE "User" SET username = 'restored_' || id, "updatedAt" = now() WHERE id = ${member.id}`
            if (fields.has("displayName")) await tx.$executeRaw`UPDATE "User" SET "displayName" = username, "updatedAt" = now() WHERE id = ${member.id}`
            if (fields.has("bio")) await tx.$executeRaw`UPDATE "User" SET bio = '', "updatedAt" = now() WHERE id = ${member.id}`
            if (fields.has("avatar")) await tx.$executeRaw`UPDATE "User" SET "avatarAssetId" = NULL, "updatedAt" = now() WHERE id = ${member.id}`
            return
        }
        case "BLOCK_STATE": {
            const blocker = await memberByKey(tx, keys[0], "SHARE")
            const blocked = await memberByKey(tx, keys[1], "SHARE")
            if (!blocker || !blocked) return
            if (payload.blocked) {
                await tx.$executeRaw`INSERT INTO "Block" ("blockerId", "blockedId") VALUES (${blocker.id}, ${blocked.id}) ON CONFLICT DO NOTHING`
                await tx.$executeRaw`DELETE FROM "Follow" WHERE ("followerId" = ${blocker.id} AND "followingId" = ${blocked.id}) OR ("followerId" = ${blocked.id} AND "followingId" = ${blocker.id})`
            } else {
                await tx.$executeRaw`DELETE FROM "Block" WHERE "blockerId" = ${blocker.id} AND "blockedId" = ${blocked.id}`
            }
            return
        }
        case "CONTENT_STATE": {
            const resourceKey = keys[0]
            const state = String(payload.state)
            if (kind === "post") {
                if (state === "DELETED") await tx.$executeRaw`DELETE FROM "Post" WHERE "resourceKey" = ${resourceKey}::uuid`
                else if (state === "HIDDEN" || state === "VISIBLE") await tx.$executeRaw`UPDATE "Post" SET moderation = ${state}::"ContentModeration", "updatedAt" = now() WHERE "resourceKey" = ${resourceKey}::uuid`
                else if (state === "EDITED") await tx.$executeRaw`UPDATE "Post" SET moderation = 'HIDDEN', "updatedAt" = now() WHERE "resourceKey" = ${resourceKey}::uuid AND version < ${Number(payload.version)}`
            } else {
                if (state === "DELETED") await tx.$executeRaw`DELETE FROM "Comment" WHERE "resourceKey" = ${resourceKey}::uuid`
                else if (state === "HIDDEN" || state === "VISIBLE") await tx.$executeRaw`UPDATE "Comment" SET moderation = ${state}::"ContentModeration", "updatedAt" = now() WHERE "resourceKey" = ${resourceKey}::uuid`
            }
            return
        }
        default:
            throw new Error(`Unknown journal kind ${entry.kind}`)
    }
}

// Retention: entries and segments older than 40 days (longer than backups) go.
export async function expireJournal(): Promise<number> {
    return withTransaction(async tx => {
        const removed = await tx.$executeRaw`
            DELETE FROM "PrivacyJournal" WHERE "segmentId" IN (
                SELECT id FROM "JournalSegment" WHERE "uploadedAt" IS NOT NULL AND "createdAt" < now() - make_interval(days => ${RETENTION_DAYS})
                  AND id < (SELECT max(id) FROM "JournalSegment"))`
        await tx.$executeRaw`
            DELETE FROM "JournalSegment" s WHERE s."uploadedAt" IS NOT NULL AND s."createdAt" < now() - make_interval(days => ${RETENTION_DAYS})
              AND s.id < (SELECT max(id) FROM "JournalSegment") AND NOT EXISTS (SELECT 1 FROM "PrivacyJournal" j WHERE j."segmentId" = s.id)`
        return removed
    })
}
