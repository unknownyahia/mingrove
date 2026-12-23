import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "../../../generated/prisma/client"
import { getConfig } from "../config"

export { Prisma } from "../../../generated/prisma/client"
export type { PrismaClient } from "../../../generated/prisma/client"

const slot = globalThis as typeof globalThis & { __mingrovePrisma?: PrismaClient }

// One client per process with a bounded pool (web 10, worker 4: DB_POOL_MAX).
// The development singleton survives hot reloads.
export function db(): PrismaClient {
    if (slot.__mingrovePrisma) return slot.__mingrovePrisma
    const config = getConfig()
    const client = new PrismaClient({
        adapter: new PrismaPg({
            connectionString: config.DATABASE_URL,
            max: config.DB_POOL_MAX,
            connectionTimeoutMillis: 5000,
            idleTimeoutMillis: 10000
        })
    })
    slot.__mingrovePrisma = client
    return client
}

export async function disconnectDb() {
    const client = slot.__mingrovePrisma
    slot.__mingrovePrisma = undefined
    if (client) await client.$disconnect()
}
