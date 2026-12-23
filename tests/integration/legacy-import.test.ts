import { mkdtempSync, readFileSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { db } from "../../lib/server/db/prisma"
import { importLegacy } from "../../scripts/migrate-legacy"
import { startApp } from "../helpers/app"
import { type RunningServer, TestClient } from "../helpers/http"

// A synthetic legacy database with the original schema and the awkward cases
// D-24 names: case collisions, invalid handles, data-URL images, a self-follow.
const directory = mkdtempSync(path.join(os.tmpdir(), "mingrove-legacy-"))
const source = path.join(directory, "legacy.db")

let app: RunningServer
beforeAll(async () => {
    const sqlite = new DatabaseSync(source)
    sqlite.exec(readFileSync("prisma/legacy/sqlite/migrations/20260502170500_init/migration.sql", "utf8"))
    const at = Date.UTC(2026, 4, 2, 12, 0, 0)
    const user = sqlite.prepare(`INSERT INTO "User" (id, username, email, password, bio, avatarData, createdAt, updatedAt) VALUES (?, ?, ?, 'Passw0rd!', ?, ?, ?, ?)`)
    user.run(1, "Alice", " Alice@Example.com ", "first", null, at, at)
    user.run(2, "alice", "alice2@example.com", "", null, at + 1, at + 1)
    user.run(3, "bad name!", "bad@example.com", "", "data:image/png;base64,AAAA", at + 2, at + 2)
    user.run(4, "dana_k", "dana@example.com", "x".repeat(250), null, at + 3, at + 3)
    const post = sqlite.prepare(`INSERT INTO "Post" (id, content, imageData, authorId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)`)
    post.run(10, "hello from alice", null, 1, at + 10, at + 10)
    post.run(11, "with an image", "https://example.com/remote.png", 4, at + 11, at + 11)
    post.run(12, "dana again", null, 4, at + 12, at + 12)
    sqlite.prepare(`INSERT INTO "Comment" (id, content, postId, authorId, createdAt, updatedAt) VALUES (20, 'nice', 10, 4, ?, ?)`).run(at + 20, at + 20)
    sqlite.prepare(`INSERT INTO "Like" (id, userId, postId, createdAt) VALUES (30, 4, 10, ?), (31, 1, 12, ?)`).run(at + 30, at + 31)
    sqlite.prepare(`INSERT INTO "Follow" (id, followerId, followingId, createdAt) VALUES (40, 4, 1, ?), (41, 1, 1, ?), (42, 2, 4, ?)`).run(at + 40, at + 41, at + 42)
    sqlite.close()
    app = await startApp()
})
afterAll(async () => {
    await app.close()
})

describe("legacy import (D-24)", () => {
    it("maps names, keeps IDs and timestamps, drops unsafe images and reports every change", async () => {
        const before = statSync(source).mtimeMs
        const report = await importLegacy(source, { reportDir: path.join(directory, "private") })
        expect(statSync(source).mtimeMs).toBe(before)
        expect(report.target).toEqual({ users: 4, posts: 3, comments: 1, likes: 2, follows: 2 })
        expect(report.checks).toEqual({ followPairs: true, likePairs: true, sequencesPastImport: true })
        expect(report.changedHandles).toEqual([
            { id: 1, from: "Alice", to: "alice" },
            { id: 2, from: "alice", to: "legacy_2" },
            { id: 3, from: "bad name!", to: "legacy_3" }
        ])
        expect(report.droppedImages.map(item => [item.kind, item.id])).toEqual([["avatar", 3], ["post", 11]])
        expect(report.rejected).toEqual([{ kind: "follow", id: 41, reason: "self-follow" }])
        const alice = await db().user.findUniqueOrThrow({ where: { id: 1 } })
        expect(alice).toMatchObject({ username: "alice", displayName: "Alice", email: "alice@example.com", lifecycle: "ACTIVE" })
        expect(alice.passwordHash.startsWith("$argon2id$")).toBe(true)
        expect((await db().user.findUniqueOrThrow({ where: { id: 4 } })).bio).toHaveLength(200)
        expect((await db().post.findUniqueOrThrow({ where: { id: 10 } })).createdAt.toISOString()).toBe(new Date(Date.UTC(2026, 4, 2, 12, 0, 0) + 10).toISOString())
        const credentialsFile = path.join(directory, "private", "rehearsal-credentials.json")
        expect(statSync(credentialsFile).mode & 0o777).toBe(0o600)
        // A rehearsal account signs in with its new password and is asked to enroll MFA.
        const credentials = JSON.parse(readFileSync(credentialsFile, "utf8")) as Array<{ email: string; password: string }>
        const login = await new TestClient(app.base).post("/api/auth/login", { email: credentials[0].email, password: credentials[0].password })
        expect(login.body.data).toMatchObject({ state: "CHALLENGE", next: "ENROLL_MFA" })
        // New rows get IDs after the imported maximum.
        const created = await db().post.create({ data: { authorId: 1, content: "after import" } })
        expect(created.id).toBeGreaterThan(12)
        await expect(importLegacy(source, { reportDir: path.join(directory, "private") })).rejects.toThrow(/already has accounts/)
    })
})
