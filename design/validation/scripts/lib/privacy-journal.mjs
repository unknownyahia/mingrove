// Reference implementation of the privacy journal (MINGROVE section 6.5;
// DECISIONS D-10 and D-11). The application ports this to
// lib/server/services/privacyJournal.ts (append), the maintenance worker
// (shipSegment) and scripts/privacy-reconcile.ts (verifyChain, reconcile).
//
// Guarantees:
// - appendJournal runs inside the transaction that makes the change, after the
//   scope's lock is held, so a journal row exists exactly when the change
//   committed and seq order within one scope is commit order.
// - Payloads hold states and stable keys, never member text.
// - shipSegment allocates a segment (entries, body hash, chain link) in one
//   transaction and uploads it afterwards. The body is rebuilt byte-for-byte
//   from immutable rows, so a failed upload is retried with identical bytes.
// - The store is write-once (object lock): the worker's credentials can create
//   objects but cannot overwrite or delete them.
import { createHash, randomBytes } from "node:crypto"
import { hash } from "@node-rs/argon2"
import { withTransaction } from "./tx.mjs"

export const SEGMENT_FORMAT = "mingrove-privacy-journal/1"
export const SHIPPER_LOCK_KEY = 7_302_190_001n // one-key advisory space: named singletons
const MAX_ENTRIES = 1000

export const scope = {
    account: identityKey => `account:${identityKey}`,
    credentials: identityKey => `credentials:${identityKey}`,
    profile: identityKey => `profile:${identityKey}`,
    post: resourceKey => `post:${resourceKey}`,
    comment: resourceKey => `comment:${resourceKey}`,
    block: (blockerKey, blockedKey) => `block:${blockerKey}:${blockedKey}`
}

export async function appendJournal(client, scopeKey, kind, payload) {
    const { rows } = await client.query(
        'INSERT INTO "PrivacyJournal" ("scopeKey", kind, payload) VALUES ($1, $2, $3) RETURNING seq',
        [scopeKey, kind, JSON.stringify(payload)]
    )
    return BigInt(rows[0].seq)
}

function sha256(text) {
    return createHash("sha256").update(text, "utf8").digest()
}

// Deterministic NDJSON body: a header line, then one line per entry in seq
// order. Keys are written in a fixed order; timestamps keep millisecond
// precision, matching timestamptz(3).
export function segmentBody(entries, prevSha256) {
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

export function parseSegment(body) {
    const [headerLine, ...rest] = body.trimEnd().split("\n")
    const header = JSON.parse(headerLine)
    if (header.format !== SEGMENT_FORMAT) throw new Error("Unknown segment format")
    const entries = rest.map(line => {
        const value = JSON.parse(line)
        return { seq: BigInt(value.seq), scopeKey: value.scope, kind: value.kind, payload: value.payload, createdAt: value.at }
    })
    if (entries.length !== header.entryCount) throw new Error("Segment entry count mismatch")
    return { header, entries, sha256: sha256(body) }
}

function objectKeyFor(minSeq, digest) {
    return `privacy-journal/${String(minSeq).padStart(20, "0")}-${digest.toString("hex").slice(0, 16)}.ndjson`
}

async function entriesOf(client, segmentId) {
    const { rows } = await client.query(
        'SELECT seq, "scopeKey", kind, payload, "createdAt" FROM "PrivacyJournal" WHERE "segmentId" = $1 ORDER BY seq',
        [segmentId]
    )
    return rows
}

// One shipper run: finish a pending upload if there is one, otherwise allocate
// and upload the next segment. Returns the segment uploaded, or null.
export async function shipSegment(pool, store, { maxEntries = MAX_ENTRIES } = {}) {
    const allocated = await withTransaction(pool, async client => {
        const lock = await client.query("SELECT pg_try_advisory_xact_lock($1::bigint) AS ok", [SHIPPER_LOCK_KEY.toString()])
        if (!lock.rows[0].ok) return null
        const pending = await client.query(
            'SELECT id, "objectKey", sha256, "prevSha256" FROM "JournalSegment" WHERE "uploadedAt" IS NULL'
        )
        if (pending.rowCount) {
            const segment = pending.rows[0]
            return { ...segment, body: segmentBody(await entriesOf(client, segment.id), segment.prevSha256) }
        }
        const { rows } = await client.query(
            'SELECT seq, "scopeKey", kind, payload, "createdAt" FROM "PrivacyJournal" WHERE "segmentId" IS NULL ORDER BY seq LIMIT $1 FOR UPDATE',
            [maxEntries]
        )
        if (!rows.length) return null
        const head = await client.query('SELECT sha256 FROM "JournalSegment" ORDER BY id DESC LIMIT 1')
        const prevSha256 = head.rows[0]?.sha256 ?? null
        const body = segmentBody(rows, prevSha256)
        const digest = sha256(body)
        const objectKey = objectKeyFor(rows[0].seq, digest)
        const inserted = await client.query(
            'INSERT INTO "JournalSegment" ("objectKey", "entryCount", "minSeq", "maxSeq", sha256, "prevSha256") VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
            [objectKey, rows.length, rows[0].seq, rows[rows.length - 1].seq, digest, prevSha256]
        )
        await client.query(
            'UPDATE "PrivacyJournal" SET "segmentId" = $1 WHERE seq = ANY($2::bigint[])',
            [inserted.rows[0].id, rows.map(row => row.seq)]
        )
        return { id: inserted.rows[0].id, objectKey, sha256: digest, prevSha256, body }
    })
    if (!allocated) return null
    await store.put(allocated.objectKey, allocated.body)
    await pool.query('UPDATE "JournalSegment" SET "uploadedAt" = now() WHERE id = $1 AND "uploadedAt" IS NULL', [allocated.id])
    return allocated
}

// Loads every stored segment, checks each body hash, and links the segments
// into one chain by prevSha256. The oldest retained segment may point at a
// segment that retention has already expired; any other unlinked segment, a
// fork or an altered body (which breaks the link after it) is an error.
export async function verifyChain(store) {
    const segments = []
    for (const key of await store.list("privacy-journal/")) segments.push({ key, ...parseSegment(await store.get(key)) })
    const hashes = new Set(segments.map(segment => segment.sha256.toString("hex")))
    const byPrev = new Map()
    const starts = []
    for (const segment of segments) {
        const prev = segment.header.prevSha256
        if (prev && hashes.has(prev)) {
            if (byPrev.has(prev)) throw new Error(`Journal fork after ${prev}`)
            byPrev.set(prev, segment)
        } else {
            starts.push(segment)
        }
    }
    if (segments.length && starts.length !== 1) {
        throw new Error(`Journal chain broken: ${starts.length} unlinked segments`)
    }
    const chain = []
    for (let next = starts[0]; next; next = byPrev.get(next.sha256.toString("hex"))) chain.push(next)
    if (chain.length !== segments.length) throw new Error("Journal chain broken: unreachable segments")
    return chain
}

// ---------------------------------------------------------------------------
// Restore reconciliation (runbook steps 3 to 6 in MINGROVE section 6.5).
// Runs with the web and worker stopped, against the database restored to the
// recovery point. Imports the segments stored after the restored head,
// replays the latest entry of each affected scope, revokes every session,
// token and challenge, and moves the sequences past every imported value.
// ---------------------------------------------------------------------------
export async function reconcile(pool, store) {
    return withTransaction(pool, async client => {
        const chain = await verifyChain(store)
        const head = await client.query('SELECT sha256 FROM "JournalSegment" WHERE "uploadedAt" IS NOT NULL ORDER BY id DESC LIMIT 1')
        let start = 0
        if (head.rowCount) {
            start = chain.findIndex(segment => segment.sha256.equals(head.rows[0].sha256)) + 1
            if (start === 0) throw new Error("The restored database's newest segment is not in the stored chain")
        }
        const imported = []
        for (const segment of chain.slice(start)) {
            const known = await client.query('SELECT id FROM "JournalSegment" WHERE sha256 = $1', [segment.sha256])
            let segmentId
            if (known.rowCount) {
                segmentId = known.rows[0].id
                await client.query('UPDATE "JournalSegment" SET "uploadedAt" = coalesce("uploadedAt", now()) WHERE id = $1', [segmentId])
            } else {
                const row = await client.query(
                    'INSERT INTO "JournalSegment" ("objectKey", "entryCount", "minSeq", "maxSeq", sha256, "prevSha256", "uploadedAt") VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING id',
                    [segment.key, segment.header.entryCount, segment.header.minSeq, segment.header.maxSeq, segment.sha256,
                        segment.header.prevSha256 ? Buffer.from(segment.header.prevSha256, "hex") : null]
                )
                segmentId = row.rows[0].id
            }
            for (const entry of segment.entries) {
                const existing = await client.query('SELECT "scopeKey", kind, payload FROM "PrivacyJournal" WHERE seq = $1', [entry.seq.toString()])
                if (existing.rowCount) {
                    const row = existing.rows[0]
                    if (row.scopeKey !== entry.scopeKey || row.kind !== entry.kind || JSON.stringify(row.payload) !== JSON.stringify(entry.payload)) {
                        throw new Error(`Journal entry ${entry.seq} differs from the stored segment`)
                    }
                    await client.query('UPDATE "PrivacyJournal" SET "segmentId" = $1 WHERE seq = $2', [segmentId, entry.seq.toString()])
                } else {
                    await client.query(
                        'INSERT INTO "PrivacyJournal" (seq, "scopeKey", kind, payload, "createdAt", "segmentId") VALUES ($1, $2, $3, $4, $5, $6)',
                        [entry.seq.toString(), entry.scopeKey, entry.kind, JSON.stringify(entry.payload), entry.createdAt, segmentId]
                    )
                    imported.push(entry)
                }
            }
        }
        const latest = new Map()
        for (const entry of imported) {
            const current = latest.get(entry.scopeKey)
            if (!current || entry.seq > current.seq) latest.set(entry.scopeKey, entry)
        }
        for (const entry of [...latest.values()].sort((x, y) => (x.seq < y.seq ? -1 : 1))) {
            await applyEntry(client, entry)
        }
        const revoked = await client.query('UPDATE "Session" SET "revokedAt" = now() WHERE "revokedAt" IS NULL')
        await client.query('UPDATE "AccountToken" SET "invalidatedAt" = now() WHERE "consumedAt" IS NULL AND "invalidatedAt" IS NULL')
        await client.query('UPDATE "AuthChallenge" SET "consumedAt" = now() WHERE "consumedAt" IS NULL')
        await client.query(`SELECT setval(pg_get_serial_sequence('"PrivacyJournal"', 'seq'), GREATEST((SELECT max(seq) FROM "PrivacyJournal"), 1))`)
        await client.query(`SELECT setval(pg_get_serial_sequence('"JournalSegment"', 'id'), GREATEST((SELECT max(id) FROM "JournalSegment"), 1))`)
        return { segments: chain.length, imported: imported.length, replayedScopes: latest.size, sessionsRevoked: revoked.rowCount }
    }, { statementTimeoutMs: 60_000 })
}

async function memberByKey(client, identityKey, mode = "FOR UPDATE") {
    const { rows } = await client.query(`SELECT * FROM "User" WHERE "identityKey" = $1 ${mode}`, [identityKey])
    return rows[0] ?? null
}

// Ordered account purge (MINGROVE section 6.6). The database rejects any purge
// that deletes the User row while an avatar is still attached.
export async function purgeAccount(client, userId) {
    await client.query('DELETE FROM "Post" WHERE "authorId" = $1', [userId])
    await client.query('UPDATE "User" SET "avatarAssetId" = NULL WHERE id = $1', [userId])
    await client.query(
        `UPDATE "MediaAsset" SET state = 'DELETE_PENDING', "updatedAt" = now() WHERE "ownerId" = $1 AND state IN ('UPLOADING', 'STAGED')`,
        [userId]
    )
    await client.query('DELETE FROM "User" WHERE id = $1', [userId])
}

const UNUSABLE_SECRET_BYTES = 32

async function applyEntry(client, entry) {
    const [kind, ...keys] = entry.scopeKey.split(":")
    const payload = entry.payload
    if (entry.kind === "ACCOUNT_STATE") {
        const member = await memberByKey(client, keys[0])
        if (!member) return
        if (payload.purged) return purgeAccount(client, member.id)
        // Restrictions always apply. Lifecycle relaxations apply only when they
        // reverse a restriction that the restored row still carries.
        let lifecycle = member.lifecycle
        if (["DEACTIVATED", "DELETION_PENDING"].includes(payload.lifecycle)) lifecycle = payload.lifecycle
        else if (payload.lifecycle === "ACTIVE" && ["DEACTIVATED", "DELETION_PENDING"].includes(member.lifecycle)) lifecycle = "ACTIVE"
        await client.query(
            `UPDATE "User" SET lifecycle = $2::"AccountLifecycle", moderation = $3::"AccountModeration", role = $4::"Role",
               "suspendedAt" = CASE WHEN $3::"AccountModeration" = 'SUSPENDED' THEN coalesce("suspendedAt", now()) ELSE NULL END,
               "deactivatedAt" = CASE WHEN $2::"AccountLifecycle" = 'DEACTIVATED' THEN coalesce("deactivatedAt", now()) ELSE NULL END,
               "updatedAt" = now()
             WHERE id = $1`,
            [member.id, lifecycle, payload.moderation ?? member.moderation, payload.role ?? member.role]
        )
        return
    }
    if (entry.kind === "CREDENTIALS_CHANGED") {
        const member = await memberByKey(client, keys[0])
        if (!member) return
        // Credentials changed after the recovery point: require a password reset
        // and a new authenticator. No secret ever leaves the primary database.
        const unusable = await hash(randomBytes(UNUSABLE_SECRET_BYTES).toString("base64url"), {
            algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1
        })
        await client.query('UPDATE "User" SET "passwordHash" = $2, "authVersion" = "authVersion" + 1, "updatedAt" = now() WHERE id = $1', [member.id, unusable])
        await client.query(`UPDATE "MfaEnrollment" SET state = 'REVOKED', "revokedAt" = now(), "pendingExpiresAt" = NULL WHERE "userId" = $1 AND state <> 'REVOKED'`, [member.id])
        await client.query('UPDATE "RecoveryCode" SET "consumedAt" = now() WHERE "consumedAt" IS NULL AND "enrollmentId" IN (SELECT id FROM "MfaEnrollment" WHERE "userId" = $1)', [member.id])
        return
    }
    if (entry.kind === "PROFILE_CHANGED") {
        const member = await memberByKey(client, keys[0])
        if (!member) return
        const fields = new Set(payload.fields ?? [])
        // "restored_" is a reserved handle prefix: members cannot choose it.
        if (fields.has("username")) await client.query(`UPDATE "User" SET username = 'restored_' || id, "updatedAt" = now() WHERE id = $1`, [member.id])
        if (fields.has("displayName")) await client.query('UPDATE "User" SET "displayName" = username, "updatedAt" = now() WHERE id = $1', [member.id])
        if (fields.has("bio")) await client.query(`UPDATE "User" SET bio = '', "updatedAt" = now() WHERE id = $1`, [member.id])
        if (fields.has("avatar")) await client.query('UPDATE "User" SET "avatarAssetId" = NULL, "updatedAt" = now() WHERE id = $1', [member.id])
        return
    }
    if (entry.kind === "BLOCK_STATE") {
        const blocker = await memberByKey(client, keys[0], "FOR SHARE")
        const blocked = await memberByKey(client, keys[1], "FOR SHARE")
        if (!blocker || !blocked) return
        if (payload.blocked) {
            await client.query('INSERT INTO "Block" ("blockerId", "blockedId") VALUES ($1, $2) ON CONFLICT DO NOTHING', [blocker.id, blocked.id])
            await client.query(
                'DELETE FROM "Follow" WHERE ("followerId" = $1 AND "followingId" = $2) OR ("followerId" = $2 AND "followingId" = $1)',
                [blocker.id, blocked.id]
            )
        } else {
            await client.query('DELETE FROM "Block" WHERE "blockerId" = $1 AND "blockedId" = $2', [blocker.id, blocked.id])
        }
        return
    }
    if (entry.kind === "CONTENT_STATE") {
        const table = kind === "post" ? '"Post"' : '"Comment"'
        if (payload.state === "DELETED") {
            await client.query(`DELETE FROM ${table} WHERE "resourceKey" = $1`, [keys[0]])
        } else if (payload.state === "HIDDEN" || payload.state === "VISIBLE") {
            await client.query(`UPDATE ${table} SET moderation = $2::"ContentModeration", "updatedAt" = now() WHERE "resourceKey" = $1`, [keys[0], payload.state])
        } else if (payload.state === "EDITED") {
            // V2 only (WP17): a post whose restored version is older than payload.version is
            // hidden until its author edits it again. V1 databases never contain EDITED entries.
            await client.query(
                `UPDATE "Post" SET moderation = 'HIDDEN', "updatedAt" = now() WHERE "resourceKey" = $1 AND version < $2`,
                [keys[0], payload.version])
        }
        return
    }
    throw new Error(`Unknown journal kind ${entry.kind}`)
}
