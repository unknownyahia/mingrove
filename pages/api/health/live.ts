import type { IncomingMessage, ServerResponse } from "node:http"

export const config = { api: { bodyParser: false } }

// Liveness: the process answers. No database or storage check, no envelope.
export default function live(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("X-Content-Type-Options", "nosniff")
    if (req.method !== "GET") {
        res.statusCode = 405
        res.setHeader("Allow", "GET")
        res.end()
        return
    }
    res.statusCode = 200
    res.setHeader("Content-Type", "application/json; charset=utf-8")
    res.end(JSON.stringify({ status: "live" }))
}
