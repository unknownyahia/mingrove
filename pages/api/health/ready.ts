import { randomUUID } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import { db } from "@/lib/server/db/prisma"
import { missingMigrations } from "@/lib/server/db/schemaReady"
import { log } from "@/lib/server/observability/logger"
import { mediaStore } from "@/lib/server/storage/store"

export const config = { api: { bodyParser: false } }

// Readiness: the database answers, every migration in this build is applied,
// and object storage is reachable. Details go to the log, never the response.
export default async function ready(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Content-Type", "application/json; charset=utf-8")
    if (req.method !== "GET") {
        res.statusCode = 405
        res.setHeader("Allow", "GET")
        res.end()
        return
    }
    try {
        await db().$queryRaw`SELECT 1`
        const missing = await missingMigrations()
        if (missing.length) throw new Error(`database schema is behind this build: ${missing.join(", ")}`)
        if (!(await mediaStore().health())) throw new Error("object storage unavailable")
        res.statusCode = 200
        res.end(JSON.stringify({ status: "ready" }))
    } catch (error) {
        const requestId = randomUUID()
        log.error("readiness check failed", { requestId, error })
        res.statusCode = 503
        res.end(JSON.stringify({ error: { code: "SERVICE_UNAVAILABLE", message: "The service is unavailable." }, meta: { requestId } }))
    }
}
