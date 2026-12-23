// Applies prisma/migrations with node-postgres and records them in
// _prisma_migrations exactly as `prisma migrate deploy` does (same table, same
// SHA-256 checksum of migration.sql), so a database prepared here is seen as
// up to date by the Prisma CLI.
//
// Use it where the native Prisma schema engine cannot be downloaded (D-09).
// Releases and CI use `prisma migrate deploy`.
//
//   node scripts/dev/apply-migrations.mjs            (MIGRATION_DATABASE_URL or DATABASE_URL)
//   node scripts/dev/apply-migrations.mjs <url>
import { createHash, randomUUID } from "node:crypto"
import { readFileSync, readdirSync, existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import pg from "pg"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const migrationsDir = path.join(root, "prisma", "migrations")

export async function applyMigrations(connectionString, { log = console.log } = {}) {
    const client = new pg.Client({ connectionString })
    await client.connect()
    try {
        await client.query(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
            "id" VARCHAR(36) PRIMARY KEY NOT NULL,
            "checksum" VARCHAR(64) NOT NULL,
            "finished_at" TIMESTAMPTZ,
            "migration_name" VARCHAR(255) NOT NULL,
            "logs" TEXT,
            "rolled_back_at" TIMESTAMPTZ,
            "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
            "applied_steps_count" INTEGER NOT NULL DEFAULT 0)`)
        const names = readdirSync(migrationsDir, { withFileTypes: true })
            .filter(entry => entry.isDirectory() && existsSync(path.join(migrationsDir, entry.name, "migration.sql")))
            .map(entry => entry.name)
            .sort()
        let applied = 0
        for (const name of names) {
            const sql = readFileSync(path.join(migrationsDir, name, "migration.sql"), "utf8")
            const checksum = createHash("sha256").update(sql).digest("hex")
            const existing = await client.query(
                'SELECT checksum, finished_at FROM "_prisma_migrations" WHERE migration_name = $1 AND rolled_back_at IS NULL',
                [name])
            if (existing.rowCount) {
                const row = existing.rows[0]
                if (!row.finished_at) throw new Error(`Migration ${name} started but did not finish; resolve it first`)
                if (row.checksum !== checksum) throw new Error(`Migration ${name} was modified after it was applied`)
                continue
            }
            const id = randomUUID()
            await client.query(
                'INSERT INTO "_prisma_migrations" (id, checksum, migration_name, started_at) VALUES ($1, $2, $3, now())',
                [id, checksum, name])
            // One simple-protocol script: PostgreSQL runs it as one implicit transaction,
            // as the Prisma CLI does, so a failure leaves nothing half-applied.
            await client.query(sql)
            await client.query(
                'UPDATE "_prisma_migrations" SET finished_at = now(), applied_steps_count = 1 WHERE id = $1', [id])
            applied++
            log(`applied ${name}`)
        }
        if (!applied) log("database schema is up to date")
        return applied
    } finally {
        await client.end()
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const url = process.argv[2] ?? process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL
    if (!url) {
        console.error("Set MIGRATION_DATABASE_URL or DATABASE_URL, or pass a connection string")
        process.exit(2)
    }
    applyMigrations(url).catch(error => {
        console.error(error.message)
        process.exit(1)
    })
}
