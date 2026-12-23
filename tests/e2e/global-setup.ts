import { type ChildProcess, execFileSync, spawn } from "node:child_process"
import { rmSync } from "node:fs"
import pg from "pg"
import { applyMigrations } from "../../scripts/dev/apply-migrations.mjs"
import { databaseUrl, E2E_BASE, E2E_DB, E2E_PORT, e2eEnv, SCRATCH } from "./env"

// A fresh database with every migration and the synthetic development data
// (12 members, none with an authenticator yet), then the production build
// served by `next start`. Playwright's own webServer option starts before
// global setup, so the server is started here, after the database exists.
export default async function globalSetup() {
    const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_ADMIN_URL })
    await admin.connect()
    try {
        await admin.query(`DROP DATABASE IF EXISTS ${E2E_DB} WITH (FORCE)`)
        await admin.query(`CREATE DATABASE ${E2E_DB} ENCODING 'UTF8' LC_COLLATE 'C.UTF-8' LC_CTYPE 'C.UTF-8' TEMPLATE template0`)
    } finally {
        await admin.end()
    }
    await applyMigrations(databaseUrl(), { log: () => {} })
    rmSync(SCRATCH, { recursive: true, force: true })
    const env = { ...process.env, ...e2eEnv() }
    execFileSync("npx", ["tsx", "prisma/seed/synthetic.ts"], { env, stdio: "ignore" })

    const server: ChildProcess = spawn("npx", ["next", "start", "-p", String(E2E_PORT)], { env, stdio: ["ignore", "ignore", "inherit"], detached: true })
    const deadline = Date.now() + 60_000
    for (;;) {
        try {
            const response = await fetch(`${E2E_BASE}/api/health/ready`)
            if (response.ok) break
        } catch {
            // not listening yet
        }
        if (server.exitCode !== null) throw new Error(`next start exited with code ${server.exitCode}. Run \`npm run build\` first.`)
        if (Date.now() > deadline) throw new Error("The end-to-end server did not become ready within 60 seconds")
        await new Promise(resolve => setTimeout(resolve, 500))
    }
    return async () => {
        if (server.pid) process.kill(-server.pid, "SIGTERM")
    }
}
