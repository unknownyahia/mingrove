// Private rehearsal import of the original SQLite database (D-04, D-24;
// MINGROVE section 8). The source is opened read-only and never modified.
//
//   npm run import:legacy -- --source /path/to/dev.db [--dry-run]
//
// Writes legacy-private/import-report.json and, for rehearsal sign-in,
// legacy-private/rehearsal-credentials.json (mode 600). Both stay out of git.
import { createHash, randomBytes } from "node:crypto"
import { chmodSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { hashPassword } from "../lib/server/auth/password"
import { disconnectDb } from "../lib/server/db/prisma"
import { withTransaction } from "../lib/server/db/transaction"
import { sliceCodePoints, codePointLength } from "../lib/server/text"

interface LegacyUser { id: number; username: string; email: string; bio: string | null; avatarData: string | null; createdAt: number | string; updatedAt: number | string }
interface LegacyPost { id: number; content: string; imageData: string | null; authorId: number; createdAt: number | string; updatedAt: number | string }
interface LegacyComment { id: number; content: string; postId: number; authorId: number; createdAt: number | string; updatedAt: number | string }
interface LegacyLike { id: number; userId: number; postId: number; createdAt: number | string }
interface LegacyFollow { id: number; followerId: number; followingId: number; createdAt: number | string }

const HANDLE = /^[a-z0-9_]{3,30}$/

function time(value: number | string): Date {
    return typeof value === "number" ? new Date(value) : new Date(value)
}

function argument(name: string) {
    const index = process.argv.indexOf(name)
    return index >= 0 ? process.argv[index + 1] : undefined
}

export async function importLegacy(source: string, options: { dryRun?: boolean; reportDir?: string } = {}) {
    const sqlite = new DatabaseSync(source, { readOnly: true })
    const integrity = (sqlite.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check
    const foreignKeys = sqlite.prepare("PRAGMA foreign_key_check").all()
    const read = <T>(sql: string) => sqlite.prepare(sql).all() as unknown as T[]
    const users = read<LegacyUser>(`SELECT id, username, email, bio, avatarData, createdAt, updatedAt FROM "User" ORDER BY id`)
    const posts = read<LegacyPost>(`SELECT id, content, imageData, authorId, createdAt, updatedAt FROM "Post" ORDER BY id`)
    const comments = read<LegacyComment>(`SELECT id, content, postId, authorId, createdAt, updatedAt FROM "Comment" ORDER BY id`)
    const likes = read<LegacyLike>(`SELECT id, userId, postId, createdAt FROM "Like" ORDER BY id`)
    const follows = read<LegacyFollow>(`SELECT id, followerId, followingId, createdAt FROM "Follow" ORDER BY id`)
    sqlite.close()

    const report = {
        source: { path: path.basename(source), integrity, foreignKeyProblems: foreignKeys.length, counts: { users: users.length, posts: posts.length, comments: comments.length, likes: likes.length, follows: follows.length } },
        changedHandles: [] as Array<{ id: number; from: string; to: string }>,
        droppedImages: [] as Array<{ kind: "avatar" | "post"; id: number; reason: string }>,
        trimmed: [] as Array<{ kind: string; id: number; field: string }>,
        rejected: [] as Array<{ kind: string; id: number; reason: string }>,
        target: {} as Record<string, number>,
        checks: {} as Record<string, boolean>
    }
    if (integrity !== "ok") throw new Error(`Source integrity check failed: ${integrity}`)

    // D-24 names: lower-cased handle if valid and unique, else legacy_<id>; a later ID loses a case collision.
    const taken = new Set<string>()
    const emails = new Set<string>()
    const mapped = users.map(user => {
        const lower = user.username.trim().toLowerCase()
        const handle = HANDLE.test(lower) && !taken.has(lower) && !lower.startsWith("legacy_") && !lower.startsWith("restored_") ? lower : `legacy_${user.id}`
        taken.add(handle)
        if (handle !== user.username) report.changedHandles.push({ id: user.id, from: user.username, to: handle })
        const email = user.email.trim().toLowerCase()
        if (emails.has(email)) throw new Error(`Email collision for user ${user.id}; stop for manual review`)
        emails.add(email)
        const bio = user.bio ?? ""
        if (codePointLength(bio) > 200) report.trimmed.push({ kind: "user", id: user.id, field: "bio" })
        if (user.avatarData) report.droppedImages.push({ kind: "avatar", id: user.id, reason: "legacy images are re-imported through the media pipeline manually" })
        return { ...user, handle, email, displayName: sliceCodePoints(user.username.trim(), 60) || handle, bio: sliceCodePoints(bio, 200) }
    })
    const userIds = new Set(users.map(user => user.id))
    const validPosts = posts.filter(post => {
        if (!userIds.has(post.authorId)) return report.rejected.push({ kind: "post", id: post.id, reason: "missing author" }) && false
        if (!post.content.trim()) return report.rejected.push({ kind: "post", id: post.id, reason: "empty content" }) && false
        if (post.imageData) report.droppedImages.push({ kind: "post", id: post.id, reason: "legacy images are re-imported through the media pipeline manually" })
        if (codePointLength(post.content.trim()) > 280) report.trimmed.push({ kind: "post", id: post.id, field: "content" })
        return true
    })
    const postIds = new Set(validPosts.map(post => post.id))
    const validComments = comments.filter(comment => {
        if (!postIds.has(comment.postId) || !userIds.has(comment.authorId)) return report.rejected.push({ kind: "comment", id: comment.id, reason: "missing parent" }) && false
        if (!comment.content.trim()) return report.rejected.push({ kind: "comment", id: comment.id, reason: "empty content" }) && false
        if (codePointLength(comment.content.trim()) > 220) report.trimmed.push({ kind: "comment", id: comment.id, field: "content" })
        return true
    })
    const validLikes = likes.filter(like => (postIds.has(like.postId) && userIds.has(like.userId)) || (report.rejected.push({ kind: "like", id: like.id, reason: "missing parent" }) && false))
    const validFollows = follows.filter(follow => {
        if (!userIds.has(follow.followerId) || !userIds.has(follow.followingId)) return report.rejected.push({ kind: "follow", id: follow.id, reason: "missing member" }) && false
        if (follow.followerId === follow.followingId) return report.rejected.push({ kind: "follow", id: follow.id, reason: "self-follow" }) && false
        return true
    })

    // Passwords are never imported: each rehearsal account gets a new random one.
    const credentials: Array<{ id: number; email: string; username: string; password: string }> = []
    const hashes = new Map<number, string>()
    for (const user of mapped) {
        const password = randomBytes(18).toString("base64url")
        credentials.push({ id: user.id, email: user.email, username: user.handle, password })
        hashes.set(user.id, await hashPassword(password))
    }

    if (!options.dryRun) {
        await withTransaction(async tx => {
            const existing = await tx.$queryRaw<{ count: number }[]>`SELECT count(*)::int AS count FROM "User"`
            if (existing[0].count > 0) throw new Error("The target database already has accounts; import into an empty, migrated database")
            for (const user of mapped) {
                await tx.$executeRaw`
                    INSERT INTO "User" (id, username, "displayName", email, "passwordHash", bio, lifecycle, moderation, role, "emailVerifiedAt", "createdAt", "updatedAt")
                    VALUES (${user.id}, ${user.handle}, ${user.displayName}, ${user.email}, ${hashes.get(user.id)!}, ${user.bio}, 'ACTIVE', 'CLEAR', 'MEMBER',
                            ${time(user.createdAt)}, ${time(user.createdAt)}, ${time(user.updatedAt)})`
            }
            for (const post of validPosts) {
                await tx.$executeRaw`
                    INSERT INTO "Post" (id, "authorId", content, "createdAt", "updatedAt")
                    VALUES (${post.id}, ${post.authorId}, ${sliceCodePoints(post.content.trim(), 280)}, ${time(post.createdAt)}, ${time(post.updatedAt)})`
            }
            for (const comment of validComments) {
                await tx.$executeRaw`
                    INSERT INTO "Comment" (id, "postId", "authorId", content, "createdAt", "updatedAt")
                    VALUES (${comment.id}, ${comment.postId}, ${comment.authorId}, ${sliceCodePoints(comment.content.trim(), 220)}, ${time(comment.createdAt)}, ${time(comment.updatedAt)})`
            }
            for (const like of validLikes) {
                await tx.$executeRaw`INSERT INTO "Like" (id, "userId", "postId", "createdAt") VALUES (${like.id}, ${like.userId}, ${like.postId}, ${time(like.createdAt)})`
            }
            for (const follow of validFollows) {
                await tx.$executeRaw`INSERT INTO "Follow" (id, "followerId", "followingId", "createdAt") VALUES (${follow.id}, ${follow.followerId}, ${follow.followingId}, ${time(follow.createdAt)})`
            }
            for (const table of ["User", "Post", "Comment", "Like", "Follow"]) {
                await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), GREATEST((SELECT max(id) FROM "${table}"), 1))`)
            }
            const counts = await tx.$queryRaw<Array<Record<string, number>>>`
                SELECT (SELECT count(*) FROM "User")::int AS users, (SELECT count(*) FROM "Post")::int AS posts,
                       (SELECT count(*) FROM "Comment")::int AS comments, (SELECT count(*) FROM "Like")::int AS likes,
                       (SELECT count(*) FROM "Follow")::int AS follows`
            report.target = counts[0]
            const pairs = await tx.$queryRaw<{ pairs: string }[]>`SELECT string_agg("followerId" || '>' || "followingId", ',' ORDER BY "followerId", "followingId") AS pairs FROM "Follow"`
            const expectedPairs = validFollows.map(follow => `${follow.followerId}>${follow.followingId}`).sort((a, b) => {
                const [a1, a2] = a.split(">").map(Number)
                const [b1, b2] = b.split(">").map(Number)
                return a1 - b1 || a2 - b2
            }).join(",")
            report.checks.followPairs = (pairs[0].pairs ?? "") === expectedPairs
            const likeDigest = await tx.$queryRaw<{ digest: string }[]>`SELECT md5(string_agg("userId" || ':' || "postId", ',' ORDER BY "userId", "postId")) AS digest FROM "Like"`
            const expectedLikes = createHash("md5").update(validLikes.map(like => [like.userId, like.postId] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(pair => `${pair[0]}:${pair[1]}`).join(",")).digest("hex")
            report.checks.likePairs = likeDigest[0].digest === expectedLikes
            const next = await tx.$queryRaw<{ next: number }[]>`SELECT nextval(pg_get_serial_sequence('"Post"', 'id'))::int AS next`
            report.checks.sequencesPastImport = next[0].next > Math.max(0, ...validPosts.map(post => post.id))
            await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"Post"', 'id'), GREATEST((SELECT max(id) FROM "Post"), 1))`)
        }, { statementTimeoutMs: 120_000, timeoutMs: 300_000 })
    }
    const directory = options.reportDir ?? "legacy-private"
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    writeFileSync(path.join(directory, "import-report.json"), JSON.stringify(report, null, 2))
    const credentialsFile = path.join(directory, "rehearsal-credentials.json")
    writeFileSync(credentialsFile, JSON.stringify(credentials, null, 2), { mode: 0o600 })
    chmodSync(credentialsFile, 0o600)
    return report
}

if (process.argv[1]?.endsWith("migrate-legacy.ts")) {
    const source = argument("--source")
    if (!source) {
        console.error("Usage: npm run import:legacy -- --source /path/to/dev.db [--dry-run]")
        process.exit(2)
    }
    importLegacy(source, { dryRun: process.argv.includes("--dry-run") })
        .then(report => console.log(JSON.stringify({ source: report.source.counts, target: report.target, checks: report.checks, changedHandles: report.changedHandles.length, rejected: report.rejected.length }, null, 2)))
        .catch(error => {
            console.error(String(error?.message ?? error))
            process.exitCode = 1
        })
        .finally(() => disconnectDb())
}
