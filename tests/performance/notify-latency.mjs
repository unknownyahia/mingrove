// Live notification latency (PLAN section 10: p95 visible update within 2 s).
// Members 1-5 hold an inbox stream; members 6-25 like their posts. For each
// like the script measures the time from the committed response to the
// stream's inbox.changed event.
//
//   node tests/performance/notify-latency.mjs [--base http://localhost:3000] [--events 100] [--out report.json]
//
// Same prerequisites as mix.js.
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const arg = (name, fallback) => {
    const index = process.argv.indexOf(`--${name}`)
    return index >= 0 ? process.argv[index + 1] : fallback
}
const BASE = arg("base", "http://localhost:3000")
const EVENTS = Number(arg("events", 100))
const OUT = arg("out", null)
const sessions = JSON.parse(readFileSync(path.join(here, ".sessions.json"), "utf8"))
const recipients = sessions.slice(0, 5)
const actors = sessions.slice(5)
const headers = session => ({ Cookie: session.cookie, "X-Requested-With": "mingrove", "X-CSRF-Token": session.csrf, "Content-Type": "application/json" })

const waiting = new Map()
async function listen(session) {
    const response = await fetch(`${BASE}/api/notifications/stream`, { headers: headers(session) })
    if (!response.ok) throw new Error(`stream for ${session.userId}: ${response.status}`)
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    ;(async () => {
        for (;;) {
            const { value, done } = await reader.read()
            if (done) return
            buffer += decoder.decode(value, { stream: true })
            let index
            while ((index = buffer.indexOf("\n\n")) >= 0) {
                const event = buffer.slice(0, index)
                buffer = buffer.slice(index + 2)
                if (event.includes("event: inbox.changed")) {
                    const pending = waiting.get(session.userId)
                    if (pending) {
                        waiting.delete(session.userId)
                        pending(performance.now())
                    }
                }
            }
        }
    })()
    return reader
}

const readers = await Promise.all(recipients.map(listen))
await new Promise(resolve => setTimeout(resolve, 500))
const posts = new Map()
for (const recipient of recipients) {
    const page = await fetch(`${BASE}/api/posts?scope=profile&authorId=${recipient.userId}&limit=50`, { headers: headers(recipient) }).then(r => r.json())
    posts.set(recipient.userId, page.data.items.map(item => item.id))
}
const latencies = []
let missed = 0
for (let i = 0; i < EVENTS; i++) {
    const recipient = recipients[i % recipients.length]
    const actor = actors[i % actors.length]
    const ids = posts.get(recipient.userId)
    const postId = ids[Math.floor(i / recipients.length) % ids.length]
    // Clear an earlier like so this one creates a notification.
    await fetch(`${BASE}/api/likes?postId=${postId}`, { method: "DELETE", headers: headers(actor) })
    await new Promise(resolve => setTimeout(resolve, 50))
    const signal = new Promise(resolve => waiting.set(recipient.userId, resolve))
    const like = await fetch(`${BASE}/api/likes`, { method: "POST", headers: headers(actor), body: JSON.stringify({ postId }) })
    const committed = performance.now()
    if (!like.ok) throw new Error(`like failed: ${like.status}`)
    const arrived = await Promise.race([signal, new Promise(resolve => setTimeout(() => resolve(null), 5000))])
    if (arrived === null) {
        missed++
        waiting.delete(recipient.userId)
    } else latencies.push(Math.max(0, arrived - committed))
}
for (const reader of readers) await reader.cancel().catch(() => undefined)
latencies.sort((a, b) => a - b)
const at = p => latencies[Math.min(latencies.length - 1, Math.ceil((p / 100) * latencies.length) - 1)]
const report = { base: BASE, events: EVENTS, delivered: latencies.length, missed, p50: at(50), p95: at(95), max: latencies.at(-1), targetP95: 2000, met: missed === 0 && at(95) <= 2000 }
console.log(JSON.stringify(report, null, 2))
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 2))
process.exit(0)
