import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"

const prisma = (args) => execFileSync("node_modules/.bin/prisma", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"]
})

function diff(fromArgs, to) {
    return prisma(["migrate", "diff", ...fromArgs, "--to-schema", to, "--script"])
}

function writeMigration(directory, sql) {
    mkdirSync(directory, { recursive: true })
    writeFileSync(directory + "/migration.sql", sql)
}

prisma(["validate", "--schema", "reference/v1.prisma"])
prisma(["validate", "--schema", "reference/v2.prisma"])
const v1 = diff(["--from-empty"], "reference/v1.prisma")
const v2 = diff(["--from-schema", "reference/v1.prisma"], "reference/v2.prisma")

writeMigration("prisma/migrations/20261221000100_design_v1",
    v1 + "\n" + readFileSync("reference/v1.constraints.sql", "utf8"))
writeFileSync("prisma/migrations/migration_lock.toml", 'provider = "postgresql"\n')
// Deploy these as separate migrations. Any new PostgreSQL enum values must
// have committed before a subsequent conditional index uses those values.
writeFileSync("reference/v2.generated.sql", v2)
console.log("Validated both reference schemas and generated V1/V2 migration SQL.")
