import { existsSync, readdirSync } from "node:fs"
import path from "node:path"
import { db } from "./prisma"

// Migration compatibility for the readiness probe (PLAN section 12): every
// migration shipped with this build must be applied and finished. The list
// comes from prisma/migrations next to the running build; when that folder
// is absent (unit tests) the check is skipped.

let expected: string[] | null = null

function shippedMigrations(): string[] {
    if (expected) return expected
    const dir = path.join(process.cwd(), "prisma", "migrations")
    expected = existsSync(dir)
        ? readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory() && existsSync(path.join(dir, entry.name, "migration.sql"))).map(entry => entry.name).sort()
        : []
    return expected
}

export async function missingMigrations(): Promise<string[]> {
    const shipped = shippedMigrations()
    if (!shipped.length) return []
    const rows = await db().$queryRaw<Array<{ name: string }>>`
        SELECT migration_name AS name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`
    const applied = new Set(rows.map(row => row.name))
    return shipped.filter(name => !applied.has(name))
}
