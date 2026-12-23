// k6 standard load test (D-26; PLAN section 10). Pinned k6 version: v2.4.0.
//
//   k6 run tests/performance/mix.js                       25 virtual users, 10 minutes
//   k6 run -e BURST=1 tests/performance/mix.js            adds a 50-user burst
//   k6 run -e BASE_URL=http://localhost:3000 -e DURATION=3m tests/performance/mix.js
//
// Before running: seed a disposable database with `npm run db:seed:benchmark`
// (writes tests/performance/.sessions.json, one session per virtual user) and
// start the server with the same keys and raised member write limits, so the
// test measures the application rather than rate limiting:
//   RATE_LIMIT_POST_CREATE_MEMBER, RATE_LIMIT_COMMENT_CREATE_MEMBER,
//   RATE_LIMIT_SOCIAL_TOGGLE_MEMBER, RATE_LIMIT_SEARCH_MEMBER, RATE_LIMIT_READ_MEMBER,
//   RATE_LIMIT_UPLOAD_MEMBER = 100000.
import { check, sleep } from "k6"
import exec from "k6/execution"
import http from "k6/http"
import { Trend } from "k6/metrics"

const BASE = __ENV.BASE_URL || "http://localhost:3000"
const sessions = JSON.parse(open("./.sessions.json"))
const IMAGE = open("./fixtures/landscape.jpg", "b")

// D-26 request mix (percent).
const MIX = [
    ["feed", 40], ["post_detail", 15], ["profile", 10], ["people_search", 5], ["like_toggle", 10],
    ["follow_toggle", 5], ["comment", 5], ["post", 5], ["statistics", 3], ["media", 2]
]
const trends = Object.fromEntries(MIX.map(([name]) => [name, new Trend(`op_${name}`, true)]))

const steady = { executor: "constant-vus", vus: 25, duration: __ENV.DURATION || "10m" }
export const options = {
    scenarios: __ENV.BURST
        ? { steady, burst: { executor: "constant-vus", vus: 50, duration: "1m", startTime: "4m" } }
        : { steady },
    thresholds: {
        "op_feed": ["p(95)<300"], "op_post_detail": ["p(95)<300"], "op_profile": ["p(95)<300"], "op_people_search": ["p(95)<300"],
        "op_like_toggle": ["p(95)<400"], "op_follow_toggle": ["p(95)<400"], "op_comment": ["p(95)<400"], "op_post": ["p(95)<400"],
        "op_statistics": ["p(95)<50"],
        "http_req_failed": ["rate<0.005"]
    }
}

function headers(session, extra = {}) {
    return { Cookie: session.cookie, "X-Requested-With": "mingrove", "X-CSRF-Token": session.csrf, "Content-Type": "application/json", ...extra }
}

function uuid() {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
        const r = (Math.random() * 16) | 0
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16)
    })
}

function pick() {
    let roll = Math.random() * 100
    for (const [name, weight] of MIX) {
        roll -= weight
        if (roll < 0) return name
    }
    return "feed"
}

// One image post shared by every virtual user for the media share of the mix.
export function setup() {
    const session = sessions[0]
    const form = { purpose: "POST", file: http.file(IMAGE, "landscape.jpg", "image/jpeg") }
    const upload = http.post(`${BASE}/api/uploads`, form, { headers: { Cookie: session.cookie, "X-Requested-With": "mingrove", "X-CSRF-Token": session.csrf, "Idempotency-Key": uuid() } })
    const staged = upload.json("data")
    const post = http.post(`${BASE}/api/posts`, JSON.stringify({ content: "Benchmark image post", imageAssetId: staged.id, imageAltText: "Benchmark image" }), { headers: headers(session, { "Idempotency-Key": uuid() }) })
    const latest = http.get(`${BASE}/api/posts?scope=latest&limit=50`, { headers: headers(session) }).json("data.items")
    return { media: post.json("data.image.smallUrl"), postIds: latest.map(item => item.id), userIds: sessions.map(s => s.userId) }
}

export default function iteration(data) {
    const session = sessions[(exec.vu.idInTest - 1) % sessions.length]
    const op = pick()
    const anyPost = () => data.postIds[Math.floor(Math.random() * data.postIds.length)]
    const anyUser = () => data.userIds[Math.floor(Math.random() * data.userIds.length)]
    let response
    switch (op) {
        case "feed":
            response = http.get(`${BASE}/api/posts?scope=following&limit=20`, { headers: headers(session) })
            break
        case "post_detail": {
            const id = anyPost()
            response = http.get(`${BASE}/api/posts/${id}`, { headers: headers(session) })
            http.get(`${BASE}/api/posts/${id}/comments?limit=20`, { headers: headers(session) })
            break
        }
        case "profile": {
            const id = anyUser()
            response = http.get(`${BASE}/api/users/${id}`, { headers: headers(session) })
            http.get(`${BASE}/api/posts?scope=profile&authorId=${id}&limit=20`, { headers: headers(session) })
            break
        }
        case "people_search":
            response = http.get(`${BASE}/api/users?mode=people&q=bench_${Math.floor(Math.random() * 100)}&limit=20`, { headers: headers(session) })
            break
        case "like_toggle": {
            const id = anyPost()
            response = http.post(`${BASE}/api/likes`, JSON.stringify({ postId: id }), { headers: headers(session) })
            if (Math.random() < 0.5) http.del(`${BASE}/api/likes?postId=${id}`, null, { headers: headers(session) })
            break
        }
        case "follow_toggle": {
            const id = anyUser()
            if (id === session.userId) return
            response = http.post(`${BASE}/api/follows`, JSON.stringify({ targetId: id }), { headers: headers(session) })
            if (Math.random() < 0.5) http.del(`${BASE}/api/follows?targetId=${id}`, null, { headers: headers(session) })
            break
        }
        case "comment":
            response = http.post(`${BASE}/api/comments`, JSON.stringify({ postId: anyPost(), content: "Benchmark reply" }), { headers: headers(session, { "Idempotency-Key": uuid() }) })
            break
        case "post":
            response = http.post(`${BASE}/api/posts`, JSON.stringify({ content: `Benchmark post ${Date.now()}` }), { headers: headers(session, { "Idempotency-Key": uuid() }) })
            break
        case "statistics":
            response = http.get(`${BASE}/api/stats`, { headers: headers(session) })
            break
        case "media":
            response = http.get(`${BASE}${data.media}`, { headers: headers(session) })
            break
    }
    if (response) {
        trends[op].add(response.timings.duration)
        check(response, { [`${op} succeeded`]: r => r.status < 400 })
    }
    sleep(0.5 + Math.random())
}
