// Test-only endpoint for the isolated design harness. Never mount this in Mingrove.
import type { NextApiRequest, NextApiResponse } from "next"
import { randomBytes } from "node:crypto"
import { hash, verify } from "@node-rs/argon2"
import sharp from "sharp"
import { z } from "zod"
import { prisma } from "../../lib/db"

const requestSchema = z.object({ sample: z.literal("isolated-design-proof") }).strict()

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store")
    if (req.method !== "POST" || !requestSchema.safeParse(req.body).success) {
        return res.status(400).json({ ok: false })
    }

    let fixtureId: number | undefined
    try {
        const password = randomBytes(24).toString("base64url")
        const passwordHash = await hash(password, {
            // @node-rs/argon2's value 2 denotes Argon2id and is compatible with isolatedModules.
            algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1
        })
        if (!await verify(passwordHash, password) || await verify(passwordHash, password + "x")) {
            throw new Error("Argon2id verification failed")
        }
        const fixture = await prisma.user.create({
            data: {
                username: "probe_" + randomBytes(6).toString("hex"),
                email: randomBytes(10).toString("hex") + "@example.invalid",
                displayName: "Compatibility fixture",
                passwordHash
            }
        })
        fixtureId = fixture.id
        const persisted = await prisma.user.update({
            where: { id: fixture.id },
            data: { bio: "Updated in PostgreSQL" },
            select: { bio: true }
        })
        if (persisted.bio !== "Updated in PostgreSQL") throw new Error("Database write failed")
        const input = await sharp({
            create: { width: 32, height: 32, channels: 3, background: "#245b4c" }
        }).png().toBuffer()
        const output = await sharp(input, { failOn: "warning", limitInputPixels: 20_000_000 })
            .resize(16, 16).webp().toBuffer()
        const meta = await sharp(output).metadata()
        if (meta.format !== "webp" || meta.width !== 16 || meta.height !== 16) throw new Error("Image proof failed")

        return res.status(200).json({
            ok: true,
            checks: ["Strict request validation", "Argon2id hash and verification", "Prisma PostgreSQL read/write", "Native raster conversion"],
            image: "data:image/webp;base64," + output.toString("base64")
        })
    } catch (error) {
        console.error("Compatibility probe failed", error instanceof Error ? error.message : "unknown")
        return res.status(500).json({ ok: false })
    } finally {
        if (fixtureId !== undefined) await prisma.user.delete({ where: { id: fixtureId } })
    }
}
