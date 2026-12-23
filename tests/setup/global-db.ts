// Builds the template database once per test run: every migration applied with
// the same SQL path as scripts/dev/apply-migrations.mjs. Each integration test
// file then clones it (tests/setup/database.ts).
import pg from "pg"
import { applyMigrations } from "../../scripts/dev/apply-migrations.mjs"

export const TEMPLATE_DB = "mingrove_test_template"

export function adminUrl(): string {
    const url = process.env.TEST_DATABASE_ADMIN_URL
    if (!url) throw new Error("Set TEST_DATABASE_ADMIN_URL to a PostgreSQL URL whose role can create databases")
    return url
}

export function urlFor(database: string): string {
    const url = new URL(adminUrl())
    url.pathname = `/${database}`
    return url.toString()
}

export default async function setup() {
    const admin = new pg.Client({ connectionString: adminUrl() })
    await admin.connect()
    try {
        await admin.query(`DROP DATABASE IF EXISTS ${TEMPLATE_DB} WITH (FORCE)`)
        await admin.query(`CREATE DATABASE ${TEMPLATE_DB} ENCODING 'UTF8' LC_COLLATE 'C.UTF-8' LC_CTYPE 'C.UTF-8' TEMPLATE template0`)
    } finally {
        await admin.end()
    }
    await applyMigrations(urlFor(TEMPLATE_DB), { log: () => {} })
}
