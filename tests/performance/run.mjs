// Node.js twin of mix.js for machines without k6: the same D-26 request mix,
// virtual users and think time, reporting per-operation latency percentiles,
// throughput and error rates.
//
//   node tests/performance/run.mjs [--base http://localhost:3000] [--vus 25] [--duration 600] [--out report.json]
//
// Same prerequisites as mix.js (benchmark database, .sessions.json, raised
// member write limits on the server under test).
import { randomUUID } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const arg = (name, fallback) => {
    const index = process.argv.indexOf(`--${name}`)
    return index >= 0 ? process.argv[index + 1] : fallback
}
const BASE = arg("base", "http://localhost:3000")
const VUS = Number(arg("vus", 25))
const DURATION = Number(arg("duration", 600)) * 1000
const OUT = arg("out", null)
const sessions = JSON.parse(readFileSync(path.join(here, ".sessions.json"), "utf8"))
const MIX = [
    ["feed", 40], ["post_detail", 15], ["profile", 10], ["people_search", 5], ["like_toggle", 10],
    ["follow_toggle", 5], ["comment", 5], ["post", 5], ["statistics", 3], ["media", 2]
]
const TARGET = { feed: 300, post_detail: 300, profile: 300, people_search: 300, like_toggle: 400, follow_toggle: 400, comment: 400, post: 400, statistics: 50, media: 300 }

const samples = Object.fromEntries(MIX.map(([name]) => [name, []]))
const statuses = {}
let requests = 0
let failures = 0
let feedBytes = 0
let feedPages = 0

function pick() {
    let roll = Math.random() * 100
    for (const [name, weight] of MIX) {
        roll -= weight
        if (roll < 0) return name
    }
    return "feed"
}

function headers(session, extra = {}) {
    return { Cookie: session.cookie, "X-Requested-With": "mingrove", "X-CSRF-Token": session.csrf, "Content-Type": "application/json", ...extra }
}

async function call(session, method, url, body, extra) {
    const started = performance.now()
    const response = await fetch(`${BASE}${url}`, { method, headers: headers(session, extra), body: body === undefined ? undefined : JSON.stringify(body) })
    const buffer = Buffer.from(await response.arrayBuffer())
    const duration = performance.now() - started
    requests++
    statuses[response.status] = (statuses[response.status] ?? 0) + 1
    if (response.status >= 500) failures++
    return { status: response.status, duration, buffer, json: () => JSON.parse(buffer.toString("utf8")) }
}

async function setup() {
    const session = sessions[0]
    const form = new FormData()
    form.append("purpose", "POST")
    form.append("file", new Blob([readFileSync(path.join(here, "fixtures", "landscape.jpg"))], { type: "image/jpeg" }), "landscape.jpg")
    const upload = await fetch(`${BASE}/api/uploads`, { method: "POST", body: form, headers: { Cookie: session.cookie, "X-Requested-With": "mingrove", "X-CSRF-Token": session.csrf, "Idempotency-Key": randomUUID() } })
    const staged = (await upload.json()).data
    const post = await call(session, "POST", "/api/posts", { content: "Benchmark image post", imageAssetId: staged.id, imageAltText: "Benchmark image" }, { "Idempotency-Key": randomUUID() })
    const latest = await call(session, "GET", "/api/posts?scope=latest&limit=50")
    return { media: post.json().data.image.smallUrl, postIds: latest.json().data.items.map(item => item.id), userIds: sessions.map(s => s.userId) }
}

async function virtualUser(index, data, deadline) {
    const session = sessions[index % sessions.length]
    const anyPost = () => data.postIds[Math.floor(Math.random() * data.postIds.length)]
    const anyUser = () => data.userIds[Math.floor(Math.random() * data.userIds.length)]
    while (Date.now() < deadline) {
        const op = pick()
        let result
        switch (op) {
            case "feed":
                result = await call(session, "GET", "/api/posts?scope=following&limit=20")
                feedBytes += result.buffer.length
                feedPages++
                break
            case "post_detail": {
                const id = anyPost()
                result = await call(session, "GET", `/api/posts/${id}`)
                await call(session, "GET", `/api/posts/${id}/comments?limit=20`)
                break
            }
            case "profile": {
                const id = anyUser()
                result = await call(session, "GET", `/api/users/${id}`)
                await call(session, "GET", `/api/posts?scope=profile&authorId=${id}&limit=20`)
                break
            }
            case "people_search":
                result = await call(session, "GET", `/api/users?mode=people&q=bench_${Math.floor(Math.random() * 100)}&limit=20`)
                break
            case "like_toggle": {
                const id = anyPost()
                result = await call(session, "POST", "/api/likes", { postId: id })
                if (Math.random() < 0.5) await call(session, "DELETE", `/api/likes?postId=${id}`)
                break
            }
            case "follow_toggle": {
                const id = anyUser()
                if (id === session.userId) continue
                result = await call(session, "POST", "/api/follows", { targetId: id })
                if (Math.random() < 0.5) await call(session, "DELETE", `/api/follows?targetId=${id}`)
                break
            }
            case "comment":
                result = await call(session, "POST", "/api/comments", { postId: anyPost(), content: "Benchmark reply" }, { "Idempotency-Key": randomUUID() })
                break
            case "post":
                result = await call(session, "POST", "/api/posts", { content: `Benchmark post ${Date.now()}` }, { "Idempotency-Key": randomUUID() })
                break
            case "statistics":
                result = await call(session, "GET", "/api/stats")
                break
            case "media":
                result = await call(session, "GET", data.media)
                break
        }
        if (result) samples[op].push(result.duration)
        await new Promise(resolve => setTimeout(resolve, 500 + Math.random() * 1000))
    }
}

function percentile(values, p) {
    if (!values.length) return null
    const sorted = [...values].sort((a, b) => a - b)
    return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]
}

const data = await setup()
const started = Date.now()
await Promise.all(Array.from({ length: VUS }, (_, index) => virtualUser(index, data, started + DURATION)))
const seconds = (Date.now() - started) / 1000
const operations = Object.fromEntries(MIX.map(([name]) => {
    const values = samples[name]
    const p95 = percentile(values, 95)
    return [name, { count: values.length, p50: percentile(values, 50), p95, p99: percentile(values, 99), max: values.length ? Math.max(...values) : null, targetP95: TARGET[name], met: p95 !== null && p95 <= TARGET[name] }]
}))
const report = {
    base: BASE, virtualUsers: VUS, seconds: Math.round(seconds), requests, requestsPerSecond: +(requests / seconds).toFixed(1),
    serverErrorRate: +(failures / Math.max(requests, 1)).toFixed(4), statuses, feedFirstPageBytes: feedPages ? Math.round(feedBytes / feedPages) : null, operations
}
console.log(JSON.stringify(report, null, 2))
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 2))
