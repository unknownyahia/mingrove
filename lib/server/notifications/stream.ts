import type { IncomingMessage, ServerResponse } from "node:http"
import pg from "pg"
import type { MemberPrincipal } from "../auth/principal"
import { lookupSession } from "../auth/sessions"
import { getConfig } from "../config"
import { AppError } from "../errors"
import { log } from "../observability/logger"
import { INBOX_CHANNEL } from "../social/events"

// V2 server-sent events (D-23; MINGROVE section 6.8). One LISTEN connection
// per web process forwards a content-free "inbox.changed" to the recipient's
// own streams. At most three streams per member and 150 per process; every
// heartbeat (15 s) and signal re-checks the session.

const PER_MEMBER = 3
const PER_PROCESS = 150
const HEARTBEAT_MS = 15_000

interface Stream {
    userId: number
    sessionToken: string
    res: ServerResponse
    close: () => void
}

class InboxHub {
    private client: pg.Client | null = null
    private connecting: Promise<void> | null = null
    private readonly streams = new Map<number, Set<Stream>>()
    private total = 0

    count() {
        return this.total
    }

    private async listen(): Promise<void> {
        if (this.client) return
        this.connecting ??= (async () => {
            const client = new pg.Client({ connectionString: getConfig().DATABASE_URL })
            client.on("notification", message => {
                const recipient = Number(message.payload)
                if (Number.isInteger(recipient)) void this.dispatch(recipient)
            })
            client.on("error", error => {
                log.warn("inbox listener lost; reconnecting", { error })
                this.client = null
                void client.end().catch(() => undefined)
                // Streams reconcile from the durable inbox after a reconnect.
                setTimeout(() => void this.listen().then(() => this.broadcastAll()).catch(() => undefined), 1000)
            })
            await client.connect()
            await client.query(`LISTEN ${INBOX_CHANNEL}`)
            this.client = client
        })().finally(() => {
            this.connecting = null
        })
        return this.connecting
    }

    register(stream: Stream) {
        const own = this.streams.get(stream.userId) ?? new Set<Stream>()
        if (own.size >= PER_MEMBER || this.total >= PER_PROCESS) throw new AppError("RATE_LIMITED", { retryAfterSeconds: 30 })
        own.add(stream)
        this.streams.set(stream.userId, own)
        this.total++
    }

    unregister(stream: Stream) {
        const own = this.streams.get(stream.userId)
        if (own?.delete(stream)) {
            this.total--
            if (!own.size) this.streams.delete(stream.userId)
        }
    }

    async ensure() {
        await this.listen()
    }

    private async dispatch(recipientId: number) {
        for (const stream of [...(this.streams.get(recipientId) ?? [])]) await signal(stream)
    }

    private async broadcastAll() {
        for (const own of this.streams.values()) for (const stream of [...own]) await signal(stream)
    }

    async shutdown() {
        for (const own of this.streams.values()) for (const stream of [...own]) stream.close()
        await this.client?.end().catch(() => undefined)
        this.client = null
    }
}

const hub = new InboxHub()

export function inboxHub() {
    return hub
}

async function stillAuthorized(stream: Stream): Promise<boolean> {
    const lookup = await lookupSession(stream.sessionToken).catch(() => ({ status: "expired" as const }))
    return lookup.status === "valid" && lookup.session.user.id === stream.userId
}

// Writes one event and pushes it out at once. `flush` exists when a
// compression layer wraps the response; the stream also opts out of
// compression with Cache-Control: no-transform.
function send(res: ServerResponse, text: string) {
    res.write(text)
    ;(res as ServerResponse & { flush?: () => void }).flush?.()
}

async function signal(stream: Stream) {
    if (!(await stillAuthorized(stream))) return stream.close()
    send(stream.res, "event: inbox.changed\ndata: {}\n\n")
}

export async function openStream(req: IncomingMessage, res: ServerResponse, member: MemberPrincipal, sessionToken: string): Promise<void> {
    await hub.ensure()
    let heartbeat: NodeJS.Timeout | null = null
    let finished: () => void = () => undefined
    const done = new Promise<void>(resolve => {
        finished = resolve
    })
    const stream: Stream = {
        userId: member.user.id,
        sessionToken,
        res,
        close: () => {
            if (heartbeat) clearInterval(heartbeat)
            heartbeat = null
            hub.unregister(stream)
            if (!res.writableEnded) res.end()
            finished()
        }
    }
    hub.register(stream)
    res.statusCode = 200
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8")
    // no-transform keeps Next.js and proxies from compressing, and so
    // buffering, the event stream.
    res.setHeader("Cache-Control", "private, no-store, no-transform")
    res.setHeader("Connection", "keep-alive")
    res.setHeader("X-Accel-Buffering", "no")
    res.flushHeaders()
    // The client fetches the durable inbox on (re)connect; this marks the start.
    send(res, "retry: 5000\nevent: ready\ndata: {}\n\n")
    heartbeat = setInterval(async () => {
        if (!(await stillAuthorized(stream))) return stream.close()
        send(res, ": heartbeat\n\n")
    }, HEARTBEAT_MS)
    req.on("close", () => stream.close())
    await done
}
