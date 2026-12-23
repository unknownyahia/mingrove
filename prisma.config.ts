import { defineConfig } from "prisma/config"

// The migration CLI uses its own credential (MIGRATION_DATABASE_URL); the
// application connects with DATABASE_URL through the pg driver adapter
// (lib/server/db/prisma.ts). DATABASE_URL is the fallback for local work.
export default defineConfig({
    schema: "prisma/schema.prisma",
    migrations: { path: "prisma/migrations" },
    datasource: {
        url: process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgresql://localhost:5432/mingrove"
    }
})
