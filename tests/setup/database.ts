// Per-file database: a fresh clone of the migrated template, dropped afterwards.
import { randomBytes } from "node:crypto"
import pg from "pg"
import { afterAll } from "vitest"
import { TEMPLATE_DB, adminUrl, urlFor } from "./global-db"

const name = `mingrove_t_${process.pid}_${randomBytes(4).toString("hex")}`

async function admin<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
    const client = new pg.Client({ connectionString: adminUrl() })
    await client.connect()
    try {
        return await work(client)
    } finally {
        await client.end()
    }
}

// CREATE DATABASE ... TEMPLATE needs the template to have no other sessions;
// parallel files can collide for a moment, so retry briefly.
for (let attempt = 1; ; attempt++) {
    try {
        await admin(client => client.query(`CREATE DATABASE ${name} TEMPLATE ${TEMPLATE_DB}`))
        break
    } catch (error) {
        if (attempt >= 20) throw error
        await new Promise(resolve => setTimeout(resolve, 100 * attempt))
    }
}

process.env.DATABASE_URL = urlFor(name)
process.env.TEST_DATABASE_NAME = name

afterAll(async () => {
    const { disconnectDb } = await import("../../lib/server/db/prisma")
    await disconnectDb()
    await admin(client => client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`))
})
