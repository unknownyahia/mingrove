import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "../generated/prisma/client"

const globalSlot = globalThis as typeof globalThis & { proofPrisma?: PrismaClient }

export const prisma = globalSlot.proofPrisma ?? new PrismaClient({
    adapter: new PrismaPg({
        connectionString: process.env.DATABASE_URL,
        max: 4,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 10000
    })
})

if (process.env.NODE_ENV !== "production") globalSlot.proofPrisma = prisma
