import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs"
import pg from "pg"

assert.equal(process.env.DESIGN_PROOF,"1")
assert.equal(new URL(process.env.DATABASE_URL).pathname,"/proof")
const pool = new pg.Pool({connectionString:process.env.DATABASE_URL})
const prisma = (args) => execFileSync("node_modules/.bin/prisma",args,{stdio:"inherit"})
try {
    const before = (await pool.query('SELECT count(*)::int AS count FROM "User"')).rows[0].count
    for (const [path,file] of [
        ["prisma/migrations/20261221000200_design_v2","reference/v2.generated.sql"],
        ["prisma/migrations/20261221000300_design_v2_constraints","reference/v2.constraints.sql"]
    ]) {
        mkdirSync(path,{recursive:true})
        writeFileSync(path+"/migration.sql",readFileSync(file))
    }
    copyFileSync("reference/v2.prisma","prisma/schema.prisma")
    prisma(["migrate","deploy"])
    prisma(["migrate","deploy"])
    prisma(["generate"])
    const after = (await pool.query('SELECT count(*)::int AS count FROM "User"')).rows[0].count
    assert.equal(before,after)
    assert.equal((await pool.query('SELECT count(*)::int AS count FROM "Post" WHERE version<>1')).rows[0].count,0)
    const visible = await pool.query(
        'SELECT id FROM "Post" WHERE moderation=\'VISIBLE\' AND to_tsvector(\'simple\'::regconfig,content) @@ plainto_tsquery(\'simple\'::regconfig,$1)',
        ["synthetic"]
    )
    assert(visible.rowCount>0)
    const extensions=(await pool.query("SELECT to_regclass('public.notification_unread_cursor') AS idx")).rows[0]
    assert(extensions.idx)
    const post=(await pool.query('SELECT id,"authorId","resourceKey" FROM "Post" ORDER BY id LIMIT 1')).rows[0]
    const member=(await pool.query('SELECT id FROM "User" WHERE id<>$1 ORDER BY id LIMIT 1',[post.authorId])).rows[0]
    await pool.query('INSERT INTO "Bookmark" ("userId","postId") VALUES ($1,$2)',[member.id,post.id])
    await assert.rejects(pool.query('INSERT INTO "Bookmark" ("userId","postId") VALUES ($1,$2)',[member.id,post.id]),{code:"23505"})
    // D-25: notification dedupe keys name the source row only.
    const like=(await pool.query('INSERT INTO "Like" ("userId","postId") VALUES ($1,$2) ON CONFLICT ("userId","postId") DO UPDATE SET "userId"=EXCLUDED."userId" RETURNING id',[member.id,post.id])).rows[0]
    const notify=dedupeKey=>pool.query(
        'INSERT INTO "Notification" ("recipientId","actorId",kind,"targetKey","postId","dedupeKey","occurredAt","updatedAt") VALUES ($1,$2,\'LIKE\',$3,$4,$5,now(),now())',
        [post.authorId,member.id,post.resourceKey,post.id,dedupeKey])
    await notify("like:"+like.id)
    await assert.rejects(notify("like:"+post.resourceKey),{code:"23514"})
    const activity=await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='ActivityEvent' AND column_name='eventKey'")
    assert.equal(activity.rowCount,0)
    console.log("PASS additive V2.0 migration, second deploy, client generation, V1 data preservation, edit defaults, full-text query, bookmark uniqueness, identity-free dedupe keys and no ActivityEvent key")
} finally {await pool.end()}
