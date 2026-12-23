import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { checkResponse } from "./contract"

// In-process HTTP harness: the real route handlers behind a plain Node server,
// exercised with fetch and a small cookie jar. Next.js is not involved; the API
// wrapper uses only Node primitives, so behaviour is the same.

export type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void> | void

interface RouteEntry {
    pattern: RegExp
    specificity: number
    handler: Handler
}

// Maps pages/api files to URL patterns the way Next.js does.
export function routesFromModules(modules: Record<string, { default: Handler }>): RouteEntry[] {
    const entries: RouteEntry[] = []
    for (const [file, module] of Object.entries(modules)) {
        const relative = file.replace(/^.*?pages\/api\//, "").replace(/\.(ts|tsx|js)$/, "").replace(/(^|\/)index$/, "")
        const segments = relative ? relative.split("/") : []
        const pattern = segments.map(segment => (/^\[\w+\]$/.test(segment) ? "([^/]+)" : segment.replace(/[.*+?^$()|[\]\\]/g, "\\$&"))).join("/")
        const specificity = segments.reduce((sum, segment) => sum * 2 + (/^\[/.test(segment) ? 0 : 1), 1) * 100 + segments.length
        entries.push({ pattern: new RegExp(`^/api${pattern ? `/${pattern}` : ""}/?$`), specificity, handler: module.default })
    }
    return entries.sort((a, b) => b.specificity - a.specificity)
}

export function router(entries: RouteEntry[]): Handler {
    return (req, res) => {
        const path = new URL(req.url ?? "/", "http://internal").pathname
        const entry = entries.find(candidate => candidate.pattern.test(path))
        if (!entry) {
            res.statusCode = 404
            res.end("no route")
            return
        }
        return entry.handler(req, res)
    }
}

export interface RunningServer {
    base: string
    server: Server
    close(): Promise<void>
}

export async function startServer(handler: Handler): Promise<RunningServer> {
    const server = createServer((req, res) => {
        Promise.resolve(handler(req, res)).catch(error => {
            if (!res.headersSent) {
                res.statusCode = 599
                res.end(`unhandled: ${String(error?.stack ?? error)}`)
            }
        })
    })
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    const { port } = server.address() as AddressInfo
    return {
        base: `http://127.0.0.1:${port}`,
        server,
        close: () => new Promise<void>(resolve => {
            server.closeAllConnections()
            server.close(() => resolve())
        })
    }
}

export interface ApiResponse<T = any> {
    status: number
    headers: Headers
    body: T
    text: string
}

export interface RequestOptions {
    json?: unknown
    body?: BodyInit
    headers?: Record<string, string>
    csrf?: boolean | string
    idempotencyKey?: string
    origin?: string | null
    requestedWith?: string | null
}

export const APP_ORIGIN = "http://localhost:3000"

export class TestClient {
    readonly cookies = new Map<string, string>()
    csrf: string | null = null

    constructor(readonly base: string) {}

    async request<T = any>(method: string, path: string, options: RequestOptions = {}): Promise<ApiResponse<T>> {
        const headers: Record<string, string> = {}
        if (options.origin !== null) headers.origin = options.origin ?? APP_ORIGIN
        if (options.requestedWith !== null) headers["x-requested-with"] = options.requestedWith ?? "mingrove"
        if (this.cookies.size) headers.cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ")
        const csrf = typeof options.csrf === "string" ? options.csrf : options.csrf === false ? null : this.csrf
        if (csrf && method !== "GET") headers["x-csrf-token"] = csrf
        if (options.idempotencyKey) headers["idempotency-key"] = options.idempotencyKey
        let body = options.body
        if (options.json !== undefined) {
            headers["content-type"] = "application/json"
            body = JSON.stringify(options.json)
        }
        Object.assign(headers, options.headers ?? {})
        const response = await fetch(this.base + path, { method, headers, body, redirect: "manual" })
        for (const cookie of response.headers.getSetCookie()) this.storeCookie(cookie)
        const text = method === "HEAD" ? "" : await response.text()
        let parsed: any = undefined
        if ((response.headers.get("content-type") ?? "").includes("application/json")) {
            try {
                parsed = JSON.parse(text)
            } catch {
                parsed = undefined
            }
        }
        checkResponse(method, path, response.status, response.headers.get("content-type"), parsed)
        return { status: response.status, headers: response.headers, body: parsed, text }
    }

    private storeCookie(header: string) {
        const [pair, ...attributes] = header.split(";").map(part => part.trim())
        const index = pair.indexOf("=")
        const name = pair.slice(0, index)
        const value = pair.slice(index + 1)
        const expired = attributes.some(attribute => /^max-age=0$/i.test(attribute))
            || attributes.some(attribute => /^expires=/i.test(attribute) && new Date(attribute.slice(8)).getTime() < Date.now())
        if (expired || value === "") this.cookies.delete(name)
        else this.cookies.set(name, value)
    }

    get<T = any>(path: string, options?: RequestOptions) {
        return this.request<T>("GET", path, options)
    }

    post<T = any>(path: string, json: unknown = {}, options: RequestOptions = {}) {
        return this.request<T>("POST", path, { ...options, json })
    }

    put<T = any>(path: string, json: unknown, options: RequestOptions = {}) {
        return this.request<T>("PUT", path, { ...options, json })
    }

    patch<T = any>(path: string, json: unknown, options: RequestOptions = {}) {
        return this.request<T>("PATCH", path, { ...options, json })
    }

    delete<T = any>(path: string, options: RequestOptions = {}) {
        return this.request<T>("DELETE", path, options)
    }

    // Reads the CSRF value for the current session or challenge from GET /api/auth/me.
    async refreshCsrf(): Promise<any> {
        const response = await this.get("/api/auth/me")
        const view = response.body?.data
        this.csrf = view?.csrfToken ?? null
        return view
    }
}
