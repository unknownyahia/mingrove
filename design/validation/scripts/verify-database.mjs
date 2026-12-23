// Design database checks (MINGROVE sections 3, 6 and 11; DECISIONS D-01 to D-13).
// Runs only against the disposable proof database. Every record is synthetic.
import assert from "node:assert/strict"
import { randomBytes, randomUUID } from "node:crypto"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, cpSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { setTimeout as pause } from "node:timers/promises"
import pg from "pg"
import { hash } from "@node-rs/argon2"
import { withTransaction, shareMembers, lockMembers, lockPair, isEligible } from "./lib/tx.mjs"
import { appendJournal, scope, shipSegment, verifyChain, reconcile, purgeAccount } from "./lib/privacy-journal.mjs"
import { STATISTICS_SQL, STOP_WORDS, refreshStatistics, toStatisticsDto, originalMostFrequentWord } from "./lib/statistics.mjs"

assert.equal(process.env.DESIGN_PROOF, "1")
const primaryUrl = new URL(process.env.DATABASE_URL)
assert.equal(primaryUrl.pathname, "/proof")
const restoreUrl = new URL(primaryUrl); restoreUrl.pathname = "/proof_restore"
const adminUrl = new URL(primaryUrl); adminUrl.pathname = "/postgres"
const openPool = url => new pg.Pool({ connectionString: url.toString(), max: 12 })
let pool = openPool(primaryUrl)

const passwordHash = await hash(randomBytes(24).toString("base64url"), {
    algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1
})
let count = 0
function pass(label) { count++; console.log("PASS " + label) }

async function fixture(db = pool) {
    const name = "proof_" + randomBytes(5).toString("hex")
    const result = await db.query(
        'INSERT INTO "User" ("username","displayName","email","passwordHash","lifecycle","emailVerifiedAt","bio","updatedAt") VALUES ($1,$2,$3,$4,\'ACTIVE\',now(),$5,now()) RETURNING id,"identityKey",username',
        [name, "Synthetic design fixture", name + "@example.invalid", passwordHash, "Synthetic private bio"]
    )
    return result.rows[0]
}

async function attachedAsset(db, owner, purpose) {
    return (await db.query(
        'INSERT INTO "MediaAsset" ("ownerId","ownerIdentityKey",purpose,state,"stagedExpiresAt","attachedAt","updatedAt") VALUES ($1,$2,$3,\'ATTACHED\',now()+interval \'1 day\',now(),now()) RETURNING id',
        [owner.id, owner.identityKey, purpose]
    )).rows[0].id
}

async function assetState(db, id) {
    return (await db.query('SELECT state, "ownerId" FROM "MediaAsset" WHERE id=$1', [id])).rows[0]
}

// Opens two transactions and makes the second compete for the first's locks.
// isolation is READ COMMITTED unless a negative control asks otherwise.
async function race(first, second, { isolation = "READ COMMITTED", expectWait = true } = {}) {
    const a = await pool.connect()
    const b = await pool.connect()
    try {
        await a.query(`BEGIN ISOLATION LEVEL ${isolation}`)
        await b.query(`BEGIN ISOLATION LEVEL ${isolation}`)
        // The second transaction takes its snapshot before the first commits.
        await b.query("SELECT 1")
        await first(a)
        let completed = false
        const pending = second(b).then(result => { completed = true; return result })
        await pause(150)
        if (expectWait) assert.equal(completed, false, "The conflicting operation escaped the transaction lock")
        await a.query("COMMIT")
        const result = await pending
        await b.query("COMMIT")
        return result
    } catch (error) {
        await a.query("ROLLBACK").catch(() => {})
        await b.query("ROLLBACK").catch(() => {})
        throw error
    } finally {
        a.release()
        b.release()
    }
}

// Service shapes used by the checks. They follow the D-01 lock order:
// member rows (shared, ascending), then the member-pair lock, then resources.
function blockWork(actor, target, journal = true) {
    return async client => {
        await shareMembers(client, [actor.id, target.id])
        await lockPair(client, actor.id, target.id)
        await client.query('INSERT INTO "Block" ("blockerId","blockedId") VALUES ($1,$2) ON CONFLICT DO NOTHING', [actor.id, target.id])
        await client.query('DELETE FROM "Follow" WHERE ("followerId"=$1 AND "followingId"=$2) OR ("followerId"=$2 AND "followingId"=$1)', [actor.id, target.id])
        if (journal) await appendJournal(client, scope.block(actor.identityKey, target.identityKey), "BLOCK_STATE", { blocked: true, by: "member" })
    }
}
function unblockWork(actor, target) {
    return async client => {
        await shareMembers(client, [actor.id, target.id])
        await lockPair(client, actor.id, target.id)
        await client.query('DELETE FROM "Block" WHERE "blockerId"=$1 AND "blockedId"=$2', [actor.id, target.id])
        await appendJournal(client, scope.block(actor.identityKey, target.identityKey), "BLOCK_STATE", { blocked: false, by: "member" })
    }
}
function followWork(actor, target) {
    return async client => {
        const members = await shareMembers(client, [actor.id, target.id])
        await lockPair(client, actor.id, target.id)
        if (!isEligible(members.get(actor.id)) || !isEligible(members.get(target.id))) return false
        const blocked = await client.query(
            'SELECT 1 FROM "Block" WHERE ("blockerId"=$1 AND "blockedId"=$2) OR ("blockerId"=$2 AND "blockedId"=$1)',
            [actor.id, target.id]
        )
        if (blocked.rowCount) return false
        await client.query('INSERT INTO "Follow" ("followerId","followingId") VALUES ($1,$2) ON CONFLICT DO NOTHING', [actor.id, target.id])
        return true
    }
}
function likeWork(actor, post) {
    return async client => {
        const members = await shareMembers(client, [actor.id, post.authorId])
        await lockPair(client, actor.id, post.authorId)
        const target = await client.query('SELECT id FROM "Post" WHERE id=$1 AND moderation=\'VISIBLE\' FOR SHARE', [post.id])
        if (!target.rowCount || !isEligible(members.get(actor.id)) || !isEligible(members.get(post.authorId))) return false
        const blocked = await client.query(
            'SELECT 1 FROM "Block" WHERE ("blockerId"=$1 AND "blockedId"=$2) OR ("blockerId"=$2 AND "blockedId"=$1)',
            [actor.id, post.authorId]
        )
        if (blocked.rowCount) return false
        await client.query('INSERT INTO "Like" ("userId","postId") VALUES ($1,$2) ON CONFLICT DO NOTHING', [actor.id, post.id])
        return true
    }
}
async function followExists(x, y, db = pool) {
    return (await db.query('SELECT 1 FROM "Follow" WHERE "followerId"=$1 AND "followingId"=$2', [x.id, y.id])).rowCount === 1
}
async function blockExists(x, y, db = pool) {
    return (await db.query('SELECT 1 FROM "Block" WHERE "blockerId"=$1 AND "blockedId"=$2', [x.id, y.id])).rowCount === 1
}

function writeOnceStore(root) {
    return {
        failNextPut: false,
        async put(key, body) {
            if (this.failNextPut) { this.failNextPut = false; throw new Error("simulated upload failure") }
            const file = join(root, key)
            mkdirSync(dirname(file), { recursive: true })
            if (existsSync(file)) {
                if (readFileSync(file, "utf8") !== body) throw new Error("object lock: overwrite refused")
                return
            }
            writeFileSync(file, body, { flag: "wx" })
        },
        async get(key) { return readFileSync(join(root, key), "utf8") },
        async list(prefix) {
            const directory = join(root, prefix)
            return existsSync(directory) ? readdirSync(directory).sort().map(name => prefix + name) : []
        }
    }
}

const storeRoot = mkdtempSync(join(tmpdir(), "mingrove-journal-"))
try {
    // 1-2. Basic invariants ------------------------------------------------
    const a = await fixture()
    const b = await fixture()
    const c = await fixture()
    await assert.rejects(pool.query('UPDATE "User" SET "passwordHash"=$1 WHERE id=$2', ["plaintext", a.id]), { code: "23514" })
    await assert.rejects(pool.query('INSERT INTO "Follow" ("followerId","followingId") VALUES ($1,$1)', [a.id]), { code: "23514" })
    pass("database credential format and self-follow constraints")

    const post = (await pool.query('INSERT INTO "Post" ("authorId","content","updatedAt") VALUES ($1,$2,now()) RETURNING id,"authorId","resourceKey"', [b.id, "Synthetic race target"])).rows[0]
    await pool.query('INSERT INTO "Like" ("userId","postId") VALUES ($1,$2)', [a.id, post.id])
    await assert.rejects(pool.query('INSERT INTO "Like" ("userId","postId") VALUES ($1,$2)', [a.id, post.id]), { code: "23505" })
    pass("duplicate like constraint")

    // 3. D-01: block and follow serialize at READ COMMITTED in both orders ---
    assert.equal(await race(blockWork(a, b, false), followWork(a, b)), false)
    assert.equal(await followExists(a, b), false)
    await pool.query('DELETE FROM "Block" WHERE "blockerId"=$1 AND "blockedId"=$2', [a.id, b.id])
    assert.equal(await race(followWork(a, b), blockWork(a, b, false)), undefined)
    assert.equal(await followExists(a, b), false)
    assert.equal(await blockExists(a, b), true)
    await pool.query('DELETE FROM "Block" WHERE "blockerId"=$1 AND "blockedId"=$2', [a.id, b.id])
    pass("D-01 block and follow serialized at READ COMMITTED in both transaction orders")

    // 4. D-01 negative control: the same protocol at REPEATABLE READ lets a
    // follow survive a committed block, which is why V1 forbids that level.
    const rr1 = await fixture(), rr2 = await fixture()
    await race(blockWork(rr1, rr2, false), followWork(rr1, rr2), { isolation: "REPEATABLE READ" })
    const rrViolationA = (await blockExists(rr1, rr2)) && (await followExists(rr1, rr2))
    const rr3 = await fixture(), rr4 = await fixture()
    await race(followWork(rr3, rr4), blockWork(rr3, rr4, false), { isolation: "REPEATABLE READ" })
    const rrViolationB = (await blockExists(rr3, rr4)) && (await followExists(rr3, rr4))
    assert.equal(rrViolationA && rrViolationB, true, "Negative control: expected the REPEATABLE READ anomaly in both orders")
    pass("D-01 negative control: REPEATABLE READ violates the block invariant in both orders (level forbidden)")

    // 5. D-01: interactions share the author's row lock; a suspension waits for
    // them and wins against every later interaction (review M9).
    const author = await fixture(), liker1 = await fixture(), liker2 = await fixture(), liker3 = await fixture()
    const hot = (await pool.query('INSERT INTO "Post" ("authorId","content","updatedAt") VALUES ($1,$2,now()) RETURNING id,"authorId"', [author.id, "Synthetic popular post"])).rows[0]
    const t1 = await pool.connect(), t2 = await pool.connect(), t3 = await pool.connect()
    try {
        await t1.query("BEGIN ISOLATION LEVEL READ COMMITTED")
        assert.equal(await likeWork(liker1, hot)(t1), true)
        await t2.query("BEGIN ISOLATION LEVEL READ COMMITTED")
        let secondDone = false
        const second = likeWork(liker2, hot)(t2).then(result => { secondDone = true; return result })
        await pause(100)
        assert.equal(secondDone, true, "A second member's like waited for the first")
        assert.equal(await second, true)
        await t3.query("BEGIN ISOLATION LEVEL READ COMMITTED")
        let suspended = false
        const suspension = (async () => {
            await lockMembers(t3, [author.id])
            await t3.query('UPDATE "User" SET moderation=\'SUSPENDED\', "suspendedAt"=now() WHERE id=$1', [author.id])
            suspended = true
        })()
        await pause(100)
        assert.equal(suspended, false, "Suspension did not wait for in-flight interactions")
        await t1.query("COMMIT")
        await t2.query("COMMIT")
        await suspension
        await t3.query("COMMIT")
    } finally { t1.release(); t2.release(); t3.release() }
    assert.equal(await withTransaction(pool, likeWork(liker3, hot)), false)
    pass("D-01 interactions share the author row lock; a suspension waits for them and binds later ones")

    // 6. D-01: lock timeout is retried, other errors are not.
    const holder = await pool.connect()
    let retries = 0
    try {
        await holder.query("BEGIN")
        await lockPair(holder, a.id, c.id)
        const releaseLater = pause(450).then(() => holder.query("COMMIT"))
        await withTransaction(pool, client => lockPair(client, a.id, c.id), {
            lockTimeoutMs: 300, onRetry: error => { assert.equal(error.code, "55P03"); retries++ }
        })
        await releaseLater
    } finally { holder.release() }
    assert.equal(retries, 1)
    let attempts = 0
    await assert.rejects(withTransaction(pool, async client => {
        attempts++
        await client.query('INSERT INTO "Follow" ("followerId","followingId") VALUES ($1,$1)', [a.id])
    }), { code: "23514" })
    assert.equal(attempts, 1)
    pass("D-01 lock timeout (55P03) retried to success; constraint errors not retried")

    // 7. Session revocation wins over a stale sensitive operation.
    const session = (await pool.query(
        'INSERT INTO "Session" ("userId","tokenDigest","authVersion","authenticatedAt","lastSeenAt","idleExpiresAt","absoluteExpiresAt") VALUES ($1,$2,0,now(),now(),now()+interval \'7 days\',now()+interval \'30 days\') RETURNING id',
        [c.id, randomBytes(32)]
    )).rows[0]
    const mutationResult = await race(
        async client => {
            await lockMembers(client, [c.id])
            await client.query('UPDATE "Session" SET "revokedAt"=now() WHERE id=$1', [session.id])
        },
        async client => {
            await lockMembers(client, [c.id])
            const valid = await client.query('SELECT id FROM "Session" WHERE id=$1 AND "revokedAt" IS NULL AND "absoluteExpiresAt">now() FOR UPDATE', [session.id])
            if (!valid.rowCount) return false
            await client.query('UPDATE "User" SET bio=$1 WHERE id=$2', ["forbidden update", c.id])
            return true
        }
    )
    assert.equal(mutationResult, false)
    pass("session revocation wins over stale sensitive operation")

    // 8. D-06: session timestamps. A rotated session keeps its earlier
    // authentication time; createdAt comes from the database default.
    await pool.query(
        'INSERT INTO "Session" ("userId","tokenDigest","authVersion","authenticatedAt","lastSeenAt","idleExpiresAt","absoluteExpiresAt") VALUES ($1,$2,0,now()-interval \'4 minutes\',now(),now()+interval \'7 days\',now()-interval \'4 minutes\'+interval \'30 days\')',
        [c.id, randomBytes(32)]
    )
    await pool.query(
        'INSERT INTO "Session" ("userId","tokenDigest","authVersion","authenticatedAt","lastSeenAt","idleExpiresAt","absoluteExpiresAt") VALUES ($1,$2,0,$3,$3,$3::timestamptz+interval \'7 days\',$3::timestamptz+interval \'30 days\')',
        [c.id, randomBytes(32), new Date(Date.now() - 5)]
    )
    await assert.rejects(pool.query(
        'INSERT INTO "Session" ("userId","tokenDigest","authVersion","authenticatedAt","lastSeenAt","idleExpiresAt","absoluteExpiresAt") VALUES ($1,$2,0,now(),now()-interval \'1 second\',now()+interval \'1 hour\',now()+interval \'1 day\')',
        [c.id, randomBytes(32)]
    ), { code: "23514" })
    pass("D-06 rotated and client-timed sessions accepted; inconsistent session timestamps rejected")

    // 9-10. D-13 media lifecycle --------------------------------------------
    const avatar = await attachedAsset(pool, a, "AVATAR")
    await assert.rejects(pool.query('UPDATE "User" SET "avatarAssetId"=$1 WHERE id=$2', [avatar, b.id]), { code: "23514" })
    await pool.query('UPDATE "User" SET "avatarAssetId"=$1 WHERE id=$2', [avatar, a.id])
    await assert.rejects(pool.query('UPDATE "MediaAsset" SET state=\'DELETE_PENDING\' WHERE id=$1', [avatar]), { code: "23514" })
    const replacement = await attachedAsset(pool, a, "AVATAR")
    await pool.query('UPDATE "User" SET "avatarAssetId"=$1 WHERE id=$2', [replacement, a.id])
    assert.equal((await assetState(pool, avatar)).state, "DELETE_PENDING")
    await pool.query('UPDATE "User" SET "avatarAssetId"=NULL WHERE id=$1', [a.id])
    assert.equal((await assetState(pool, replacement)).state, "DELETE_PENDING")
    pass("D-13 attachment guard; avatar replacement and removal release the old asset")

    const purgeTarget = await fixture()
    const purgeAvatar = await attachedAsset(pool, purgeTarget, "AVATAR")
    await pool.query('UPDATE "User" SET "avatarAssetId"=$1 WHERE id=$2', [purgeAvatar, purgeTarget.id])
    const postImage = await attachedAsset(pool, purgeTarget, "POST")
    const imagePost = (await pool.query(
        'INSERT INTO "Post" ("authorId","content","imageAssetId","imageAltText","updatedAt") VALUES ($1,$2,$3,$4,now()) RETURNING id',
        [purgeTarget.id, "Synthetic image post", postImage, "Synthetic description"]
    )).rows[0]
    const soloImage = await attachedAsset(pool, purgeTarget, "POST")
    const soloPost = (await pool.query(
        'INSERT INTO "Post" ("authorId","content","imageAssetId","imageAltText","updatedAt") VALUES ($1,$2,$3,$4,now()) RETURNING id',
        [purgeTarget.id, "Synthetic deleted post", soloImage, "Synthetic description"]
    )).rows[0]
    await pool.query('DELETE FROM "Post" WHERE id=$1', [soloPost.id])
    assert.equal((await assetState(pool, soloImage)).state, "DELETE_PENDING")
    const staged = (await pool.query(
        'INSERT INTO "MediaAsset" ("ownerId","ownerIdentityKey",purpose,state,"stagedExpiresAt","updatedAt") VALUES ($1,$2,\'POST\',\'STAGED\',now()+interval \'1 day\',now()) RETURNING id',
        [purgeTarget.id, purgeTarget.identityKey]
    )).rows[0].id
    await assert.rejects(pool.query('DELETE FROM "User" WHERE id=$1', [purgeTarget.id]), { code: "23514" })
    await withTransaction(pool, async client => {
        await lockMembers(client, [purgeTarget.id])
        await purgeAccount(client, purgeTarget.id)
    })
    for (const id of [purgeAvatar, postImage, soloImage, staged]) {
        assert.deepEqual(await assetState(pool, id), { state: "DELETE_PENDING", ownerId: null })
    }
    assert.equal((await pool.query('SELECT 1 FROM "Post" WHERE id=$1', [imagePost.id])).rowCount, 0)
    const orphans = await pool.query(`SELECT a.id FROM "MediaAsset" a WHERE a.state = 'ATTACHED'
        AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."avatarAssetId" = a.id)
        AND NOT EXISTS (SELECT 1 FROM "Post" p WHERE p."imageAssetId" = a.id)`)
    assert.equal(orphans.rowCount, 0)
    pass("D-13 post deletion releases its image; unordered purge rejected; ordered purge releases every asset; no orphans")

    // 11. Account restriction prevents staged attachment finalization.
    const stagedAvatar = (await pool.query(
        'INSERT INTO "MediaAsset" ("ownerId","ownerIdentityKey",purpose,state,"stagedExpiresAt","updatedAt") VALUES ($1,$2,\'AVATAR\',\'STAGED\',now()+interval \'1 day\',now()) RETURNING id',
        [c.id, c.identityKey]
    )).rows[0]
    const attachment = await race(
        async client => {
            await lockMembers(client, [c.id])
            await client.query('UPDATE "User" SET lifecycle=\'DELETION_PENDING\' WHERE id=$1', [c.id])
        },
        async client => {
            await lockMembers(client, [c.id])
            const owner = await client.query('SELECT id FROM "User" WHERE id=$1 AND lifecycle=\'ACTIVE\'', [c.id])
            if (!owner.rowCount) return false
            await client.query('UPDATE "MediaAsset" SET state=\'ATTACHED\',"attachedAt"=now() WHERE id=$1', [stagedAvatar.id])
            await client.query('UPDATE "User" SET "avatarAssetId"=$1 WHERE id=$2', [stagedAvatar.id, c.id])
            return true
        }
    )
    assert.equal(attachment, false)
    assert.equal((await pool.query('SELECT state FROM "MediaAsset" WHERE id=$1', [stagedAvatar.id])).rows[0].state, "STAGED")
    await pool.query('UPDATE "User" SET lifecycle=\'ACTIVE\' WHERE id=$1', [c.id])
    pass("account restriction prevents staged attachment finalization")

    // 12. Quota reservation admits exactly one final unit.
    const quota = (await pool.query(
        'INSERT INTO "OperationalQuota" (scope,"subjectKey",metric,"windowStart","limitUnits","updatedAt") VALUES (\'ENV\',$1,\'test\',now(),1,now()) RETURNING id',
        [randomUUID()]
    )).rows[0]
    const quotaAttempts = await Promise.all(Array.from({ length: 10 }, () => pool.query(
        'UPDATE "OperationalQuota" SET "reservedUnits"="reservedUnits"+1 WHERE id=$1 AND "usedUnits"+"reservedUnits"+1<="limitUnits" RETURNING id',
        [quota.id]
    )))
    assert.equal(quotaAttempts.reduce((sum, result) => sum + result.rowCount, 0), 1)
    await assert.rejects(pool.query('UPDATE "OperationalQuota" SET "reservedUnits"=2 WHERE id=$1', [quota.id]), { code: "23514" })
    pass("ten competing independent connections admit exactly one final quota unit")

    // 13. One-time tokens, including the D-03 lost-factor token.
    const token = (await pool.query(
        'INSERT INTO "AccountToken" ("userId",purpose,"tokenDigest","authVersion","expiresAt") VALUES ($1,\'RESET_PASSWORD\',$2,0,now()+interval \'30 minutes\') RETURNING id',
        [a.id, randomBytes(32)]
    )).rows[0]
    const consume = id => pool.query(
        'UPDATE "AccountToken" SET "consumedAt"=now() WHERE id=$1 AND "consumedAt" IS NULL AND "invalidatedAt" IS NULL AND "expiresAt">now() AND ("notBefore" IS NULL OR "notBefore"<=now()) RETURNING id', [id])
    const used = await Promise.all([consume(token.id), consume(token.id)])
    assert.equal(used.reduce((sum, result) => sum + result.rowCount, 0), 1)
    await assert.rejects(pool.query(
        'INSERT INTO "AccountToken" ("userId",purpose,"tokenDigest","authVersion","expiresAt") VALUES ($1,\'RECOVER_FACTOR\',$2,0,now()+interval \'10 days\')',
        [b.id, randomBytes(32)]), { code: "23514" })
    await assert.rejects(pool.query(
        'INSERT INTO "AccountToken" ("userId",purpose,"tokenDigest","authVersion","notBefore","expiresAt") VALUES ($1,\'VERIFY_EMAIL\',$2,0,now(),now()+interval \'1 day\')',
        [b.id, randomBytes(32)]), { code: "23514" })
    const recovery = (await pool.query(
        'INSERT INTO "AccountToken" ("userId",purpose,"tokenDigest","authVersion","notBefore","expiresAt") VALUES ($1,\'RECOVER_FACTOR\',$2,0,now()+interval \'72 hours\',now()+interval \'10 days\') RETURNING id',
        [b.id, randomBytes(32)])).rows[0]
    assert.equal((await consume(recovery.id)).rowCount, 0)
    await pool.query('UPDATE "AccountToken" SET "notBefore"=now()-interval \'1 second\' WHERE id=$1', [recovery.id])
    assert.equal((await consume(recovery.id)).rowCount, 1)
    const cancelled = (await pool.query(
        'INSERT INTO "AccountToken" ("userId",purpose,"tokenDigest","authVersion","notBefore","expiresAt") VALUES ($1,\'RECOVER_FACTOR\',$2,0,now()+interval \'72 hours\',now()+interval \'10 days\') RETURNING id',
        [b.id, randomBytes(32)])).rows[0]
    // A full sign-in (password and second factor) cancels the pending recovery.
    await pool.query('UPDATE "AccountToken" SET "invalidatedAt"=now() WHERE "userId"=$1 AND purpose=\'RECOVER_FACTOR\' AND "consumedAt" IS NULL AND "invalidatedAt" IS NULL', [b.id])
    await pool.query('UPDATE "AccountToken" SET "notBefore"=now()-interval \'1 second\' WHERE id=$1', [cancelled.id])
    assert.equal((await consume(cancelled.id)).rowCount, 0)
    pass("one-time token atomic redemption; D-03 recovery token waits for notBefore and is cancelled by a full sign-in")

    // 14. D-02: at most five wrong codes per challenge, even under concurrency.
    const challenge = (await pool.query(
        'INSERT INTO "AuthChallenge" ("userId","tokenDigest",purpose,"authVersion","expiresAt") VALUES ($1,$2,\'LOGIN_MFA\',0,now()+interval \'10 minutes\') RETURNING id',
        [a.id, randomBytes(32)])).rows[0]
    const wrongCodes = await Promise.all(Array.from({ length: 12 }, () => pool.query(
        'UPDATE "AuthChallenge" SET "failedAttempts"="failedAttempts"+1 WHERE id=$1 AND "consumedAt" IS NULL AND "failedAttempts"<5 AND "expiresAt">now() RETURNING "failedAttempts"',
        [challenge.id])))
    assert.equal(wrongCodes.reduce((sum, result) => sum + result.rowCount, 0), 5)
    await assert.rejects(pool.query('UPDATE "AuthChallenge" SET "failedAttempts"=6 WHERE id=$1', [challenge.id]), { code: "23514" })
    pass("D-02 twelve concurrent wrong codes record exactly five failures; a sixth is refused")

    // 15. LISTEN/NOTIFY is transactional.
    const listener = await pool.connect()
    const sender = await pool.connect()
    try {
        await listener.query("LISTEN design_proof")
        const messages = []
        listener.on("notification", message => messages.push(message.payload))
        await sender.query("BEGIN")
        await sender.query("SELECT pg_notify($1,$2)", ["design_proof", "committed"])
        await pause(100)
        assert.deepEqual(messages, [])
        await sender.query("COMMIT")
        for (let i = 0; i < 20 && !messages.length; i++) await pause(25)
        assert.deepEqual(messages, ["committed"])
        await sender.query("BEGIN")
        await sender.query("SELECT pg_notify($1,$2)", ["design_proof", "rolled back"])
        await sender.query("ROLLBACK")
        await pause(100)
        assert.deepEqual(messages, ["committed"])
        await listener.query("UNLISTEN *")
        pass("PostgreSQL notification delivered after commit and withheld on rollback")
    } finally {
        listener.release()
        sender.release()
    }

    // 16. D-10: a journal row exists exactly when its change commits, and one
    // scope's entries are ordered by commit.
    const j1 = await fixture(), j2 = await fixture()
    const before = (await pool.query('SELECT count(*)::int AS n FROM "PrivacyJournal"')).rows[0].n
    await assert.rejects(withTransaction(pool, async client => {
        await blockWork(j1, j2)(client)
        throw Object.assign(new Error("abort after journal append"), { code: "P0001" })
    }), { code: "P0001" })
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM "PrivacyJournal"')).rows[0].n, before)
    assert.equal(await blockExists(j1, j2), false)
    await race(blockWork(j1, j2), unblockWork(j1, j2))
    const scoped = (await pool.query('SELECT payload FROM "PrivacyJournal" WHERE "scopeKey"=$1 ORDER BY seq', [scope.block(j1.identityKey, j2.identityKey)])).rows
    assert.deepEqual(scoped.map(row => row.payload.blocked), [true, false])
    assert.equal(await blockExists(j1, j2), false)
    pass("D-10 journal entry atomic with its change; per-scope journal order equals commit order")

    // 17-18. D-10: shipping, chain verification and restore reconciliation.
    const store = writeOnceStore(join(storeRoot, "bucket"))
    // Prepare the state that the backup will contain.
    const [pa, pb, pc, pd, pe, pf, pg2] = await Promise.all(Array.from({ length: 7 }, () => fixture()))
    await pool.query('INSERT INTO "Follow" ("followerId","followingId") VALUES ($1,$2),($2,$1)', [pa.id, pb.id])
    const deletedPost = (await pool.query('INSERT INTO "Post" ("authorId","content","updatedAt") VALUES ($1,$2,now()) RETURNING id,"resourceKey"', [pa.id, "Synthetic post deleted after the backup"])).rows[0]
    const hiddenPost = (await pool.query('INSERT INTO "Post" ("authorId","content","updatedAt") VALUES ($1,$2,now()) RETURNING id,"resourceKey"', [pb.id, "Synthetic post hidden after the backup"])).rows[0]
    const purgedAvatar = await attachedAsset(pool, pd, "AVATAR")
    await pool.query('UPDATE "User" SET "avatarAssetId"=$1 WHERE id=$2', [purgedAvatar, pd.id])
    const purgedImage = await attachedAsset(pool, pd, "POST")
    await pool.query('INSERT INTO "Post" ("authorId","content","imageAssetId","imageAltText","updatedAt") VALUES ($1,$2,$3,$4,now())', [pd.id, "Synthetic post of a purged member", purgedImage, "Synthetic description"])
    const enrollment = (await pool.query(
        'INSERT INTO "MfaEnrollment" ("userId",state,"encryptedSecret",nonce,"authenticationTag","keyVersion","confirmedAt") VALUES ($1,\'ACTIVE\',$2,$3,$4,\'proof-1\',now()) RETURNING id',
        [pf.id, randomBytes(20), randomBytes(12), randomBytes(16)])).rows[0]
    await pool.query(
        'INSERT INTO "Session" ("userId","tokenDigest","authVersion","authenticatedAt","lastSeenAt","idleExpiresAt","absoluteExpiresAt") VALUES ($1,$2,0,now(),now(),now()+interval \'7 days\',now()+interval \'30 days\')',
        [pg2.id, randomBytes(32)])
    // Ship everything journaled so far, so the backup holds an uploaded head.
    while (await shipSegment(pool, store)) { /* drain */ }
    const backupHeadSeq = (await pool.query('SELECT max(seq) AS seq FROM "PrivacyJournal"')).rows[0].seq

    // Take the "backup": a template copy stands in for a point-in-time restore.
    await pool.end()
    const admin = new pg.Client({ connectionString: adminUrl.toString() })
    await admin.connect()
    try {
        await admin.query("DROP DATABASE IF EXISTS proof_restore")
        await admin.query("CREATE DATABASE proof_restore TEMPLATE proof")
    } finally { await admin.end() }
    pool = openPool(primaryUrl)

    // Changes after the recovery point, through service-shaped transactions.
    await withTransaction(pool, blockWork(pa, pb))
    await withTransaction(pool, async client => {
        await shareMembers(client, [pa.id])
        await client.query('SELECT id FROM "Post" WHERE id=$1 FOR UPDATE', [deletedPost.id])
        await client.query('DELETE FROM "Post" WHERE id=$1', [deletedPost.id])
        await appendJournal(client, scope.post(deletedPost.resourceKey), "CONTENT_STATE", { state: "DELETED", by: "member" })
    })
    assert(await shipSegment(pool, store))
    await withTransaction(pool, async client => {
        await client.query('SELECT id FROM "Post" WHERE id=$1 FOR UPDATE', [hiddenPost.id])
        await client.query('UPDATE "Post" SET moderation=\'HIDDEN\' WHERE id=$1', [hiddenPost.id])
        await appendJournal(client, scope.post(hiddenPost.resourceKey), "CONTENT_STATE", { state: "HIDDEN", by: "staff", actionId: randomUUID() })
    })
    await withTransaction(pool, async client => {
        await lockMembers(client, [pc.id])
        await client.query('UPDATE "User" SET moderation=\'SUSPENDED\', "suspendedAt"=now() WHERE id=$1', [pc.id])
        await appendJournal(client, scope.account(pc.identityKey), "ACCOUNT_STATE", { lifecycle: "ACTIVE", moderation: "SUSPENDED", role: "MEMBER", by: "staff", actionId: randomUUID() })
    })
    await withTransaction(pool, async client => {
        await lockMembers(client, [pd.id])
        await purgeAccount(client, pd.id)
        await appendJournal(client, scope.account(pd.identityKey), "ACCOUNT_STATE", { purged: true, by: "system" })
    })
    await withTransaction(pool, async client => {
        await lockMembers(client, [pe.id])
        await client.query('UPDATE "User" SET bio=$2, "displayName"=$3, username=$4 WHERE id=$1', [pe.id, "Edited bio", "Edited name", "edited_" + pe.id])
        await appendJournal(client, scope.profile(pe.identityKey), "PROFILE_CHANGED", { fields: ["username", "bio", "displayName"], by: "member" })
    })
    await withTransaction(pool, async client => {
        await lockMembers(client, [pf.id])
        await client.query('UPDATE "User" SET "passwordHash"=$2, "authVersion"="authVersion"+1 WHERE id=$1', [pf.id, passwordHash])
        await appendJournal(client, scope.credentials(pf.identityKey), "CREDENTIALS_CHANGED", { reason: "PASSWORD_CHANGED", by: "member" })
    })
    await withTransaction(pool, blockWork(pb, pc))
    await withTransaction(pool, unblockWork(pb, pc))
    // A failed upload leaves the segment pending; the retry sends identical bytes.
    store.failNextPut = true
    await assert.rejects(shipSegment(pool, store), /simulated upload failure/)
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM "JournalSegment" WHERE "uploadedAt" IS NULL')).rows[0].n, 1)
    assert(await shipSegment(pool, store))
    while (await shipSegment(pool, store)) { /* drain */ }
    const chain = await verifyChain(store)
    assert(chain.length >= 3)
    const tamperedRoot = join(storeRoot, "tampered")
    cpSync(join(storeRoot, "bucket"), tamperedRoot, { recursive: true })
    const middle = join(tamperedRoot, chain[1].key)
    writeFileSync(middle, readFileSync(middle, "utf8").replace('"blocked":true', '"blocked":false'))
    await assert.rejects(verifyChain(writeOnceStore(tamperedRoot)), /chain broken/)
    pass("D-10 shipper allocates hash-chained segments, retries a failed upload byte-for-byte; tampering detected")

    const primaryMaxSeq = (await pool.query('SELECT max(seq) AS seq FROM "PrivacyJournal"')).rows[0].seq
    const restored = openPool(restoreUrl)
    try {
        assert.equal((await restored.query('SELECT max(seq) AS seq FROM "PrivacyJournal"')).rows[0].seq, backupHeadSeq)
        assert.equal(await followExists(pa, pb, restored), true)
        const report = await reconcile(restored, store)
        assert(report.imported >= 8 && report.sessionsRevoked >= 1)
        assert.equal(await blockExists(pa, pb, restored), true)
        assert.equal(await followExists(pa, pb, restored) || await followExists(pb, pa, restored), false)
        assert.equal(await blockExists(pb, pc, restored), false)
        assert.equal((await restored.query('SELECT 1 FROM "Post" WHERE id=$1', [deletedPost.id])).rowCount, 0)
        assert.equal((await restored.query('SELECT moderation FROM "Post" WHERE id=$1', [hiddenPost.id])).rows[0].moderation, "HIDDEN")
        const suspendedRow = (await restored.query('SELECT moderation, "suspendedAt" FROM "User" WHERE id=$1', [pc.id])).rows[0]
        assert.equal(suspendedRow.moderation, "SUSPENDED"); assert(suspendedRow.suspendedAt)
        assert.equal((await restored.query('SELECT 1 FROM "User" WHERE id=$1', [pd.id])).rowCount, 0)
        assert.deepEqual(await assetState(restored, purgedAvatar), { state: "DELETE_PENDING", ownerId: null })
        assert.deepEqual(await assetState(restored, purgedImage), { state: "DELETE_PENDING", ownerId: null })
        const profile = (await restored.query('SELECT bio, "displayName", username FROM "User" WHERE id=$1', [pe.id])).rows[0]
        assert.equal(profile.bio, ""); assert.equal(profile.username, "restored_" + pe.id); assert.equal(profile.displayName, profile.username)
        const credentials = (await restored.query('SELECT "passwordHash", "authVersion" FROM "User" WHERE id=$1', [pf.id])).rows[0]
        assert.notEqual(credentials.passwordHash, passwordHash); assert.equal(credentials.authVersion, 1)
        assert.equal((await restored.query('SELECT state FROM "MfaEnrollment" WHERE id=$1', [enrollment.id])).rows[0].state, "REVOKED")
        assert.equal((await restored.query('SELECT count(*)::int AS n FROM "Session" WHERE "revokedAt" IS NULL')).rows[0].n, 0)
        assert.equal((await restored.query('SELECT max(seq) AS seq FROM "PrivacyJournal"')).rows[0].seq, primaryMaxSeq)
        const next = await withTransaction(restored, client => appendJournal(client, scope.account(pg2.identityKey), "ACCOUNT_STATE", { lifecycle: "ACTIVE", moderation: "CLEAR", role: "MEMBER", by: "system" }))
        assert(next > BigInt(primaryMaxSeq))
        const again = await reconcile(restored, store)
        assert.equal(again.imported, 0)
    } finally { await restored.end() }
    pass("D-10 restore reconciliation re-applies deletions, blocks, suspensions, purges, profile and credential resets; revokes sessions; advances sequences; idempotent")

    // 19. D-12: the SQL statistics match the original JavaScript word metric over
    // eligible members and visible posts, and exclude everything else.
    const eligibleContents = async () => (await pool.query(`SELECT p.content FROM "Post" p JOIN "User" u ON u.id = p."authorId"
        WHERE p.moderation = 'VISIBLE' AND u.lifecycle = 'ACTIVE' AND u.moderation = 'CLEAR' AND u."emailVerifiedAt" IS NOT NULL`)).rows.map(row => row.content)
    const writer = await fixture(), suspendedWriter = await fixture()
    await pool.query('INSERT INTO "Post" ("authorId","content","updatedAt") VALUES ($1,$2,now())', [writer.id,
        "Hello, WORLD! hello-world; \u00dcn\u00efcode caf\u00e9 na\u00efve 123 abc_def\tTAB\nnewline \u212aELVIN don't stop the you-know-what 2026"])
    const baseline = originalMostFrequentWord(await eligibleContents())
    const repeat = (word, times) => Array(times).fill(word).join(" ")
    const perPost = Math.floor(281 / 13)
    const needed = Math.floor(baseline.count / perPost) + 1
    for (let i = 0; i < needed; i++) {
        await pool.query('INSERT INTO "Post" ("authorId","content",moderation,"updatedAt") VALUES ($1,$2,\'HIDDEN\',now())', [writer.id, repeat("zzhiddenword", perPost)])
        await pool.query('INSERT INTO "Post" ("authorId","content","updatedAt") VALUES ($1,$2,now())', [suspendedWriter.id, repeat("zzsuspension", perPost)])
    }
    await pool.query('UPDATE "User" SET moderation=\'SUSPENDED\', "suspendedAt"=now() WHERE id=$1', [suspendedWriter.id])
    const sqlStats = (await pool.query(STATISTICS_SQL, [STOP_WORDS])).rows[0]
    const jsWord = originalMostFrequentWord(await eligibleContents())
    assert.deepEqual({ word: sqlStats.topWord ?? "", count: sqlStats.topWordCount }, jsWord)
    const everything = originalMostFrequentWord((await pool.query('SELECT content FROM "Post"')).rows.map(row => row.content))
    assert(["zzhiddenword", "zzsuspension"].includes(everything.word), "Exclusion fixture did not dominate the unfiltered word count")
    const snapshot = await withTransaction(pool, async client => {
        await refreshStatistics(client)
        return (await client.query('SELECT * FROM "StatisticsSnapshot" WHERE id = 1')).rows[0]
    })
    const dto = toStatisticsDto(snapshot)
    assert.equal(dto.totalPosts, sqlStats.posts)
    assert.equal(dto.averagePostsPerUser, sqlStats.posts / sqlStats.members)
    assert.equal(dto.averageFollowersPerUser, sqlStats.follows / sqlStats.members)
    await assert.rejects(pool.query('INSERT INTO "StatisticsSnapshot" (id,members,posts,comments,likes,follows,"computedAt") VALUES (2,0,0,0,0,0,now())'), { code: "23514" })
    pass("D-12 SQL statistics equal the original JavaScript word metric on eligible content; hidden and suspended content excluded; single snapshot row")

    console.log(`Design database checks passed: ${count}`)
} finally {
    await pool.end().catch(() => {})
    const admin = new pg.Client({ connectionString: adminUrl.toString() })
    await admin.connect().then(() => admin.query("DROP DATABASE IF EXISTS proof_restore")).catch(() => {}).finally(() => admin.end().catch(() => {}))
    rmSync(storeRoot, { recursive: true, force: true })
}
