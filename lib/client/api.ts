import { USER_MESSAGES } from "../api/contract.generated"

// Typed API client (MINGROVE section 7, "Client component contracts"): works on
// the {data, meta} envelope, returns a typed error, attaches the CSRF value on
// mutations and the application header on every request. Credentials never go
// into URLs, query keys or browser storage.

export class ApiError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        readonly userMessage: string,
        readonly fields: Record<string, string> | undefined,
        readonly requestId: string | undefined,
        readonly retryAfterSeconds?: number,
        // The server's own text. Services only supply safe, specific text (for
        // example the date factor recovery opens); otherwise it is generic.
        readonly serverMessage?: string
    ) {
        super(userMessage)
        this.name = "ApiError"
    }
}

export function messageFor(code: string): string {
    return (USER_MESSAGES as Record<string, string>)[code] ?? USER_MESSAGES.INTERNAL_ERROR
}

let csrfToken: string | null = null

export function setCsrfToken(token: string | null) {
    csrfToken = token
}

export function currentCsrfToken() {
    return csrfToken
}

export interface Page<T> {
    items: T[]
    nextCursor: string | null
}

interface RequestOptions {
    body?: unknown
    form?: FormData
    idempotencyKey?: string
    csrf?: string | null
    signal?: AbortSignal
}

// Session expiry and restriction handlers registered by the SessionProvider.
type Listener = (error: ApiError) => void
const listeners = new Set<Listener>()

export function onAuthError(listener: Listener) {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<{ data: T; nextCursor: string | null }> {
    const headers: Record<string, string> = { "X-Requested-With": "mingrove", Accept: "application/json" }
    if (method !== "GET") {
        const token = options.csrf !== undefined ? options.csrf : csrfToken
        if (token) headers["X-CSRF-Token"] = token
    }
    if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey
    let body: BodyInit | undefined
    if (options.form) body = options.form
    else if (options.body !== undefined) {
        headers["Content-Type"] = "application/json"
        body = JSON.stringify(options.body)
    }
    let response: Response
    try {
        response = await fetch(path, { method, headers, body, credentials: "same-origin", signal: options.signal, cache: "no-store" })
    } catch (error) {
        if ((error as Error).name === "AbortError") throw error
        throw new ApiError(0, "SERVICE_UNAVAILABLE", messageFor("SERVICE_UNAVAILABLE"), undefined, undefined)
    }
    const text = await response.text()
    let payload: { data?: T; meta?: { requestId?: string; nextCursor?: string | null }; error?: { code: string; message?: string; fields?: Record<string, string>; retryAfterSeconds?: number } } = {}
    try {
        payload = text ? JSON.parse(text) : {}
    } catch {
        payload = {}
    }
    if (!response.ok || payload.error) {
        const code = payload.error?.code ?? (response.status >= 500 ? "INTERNAL_ERROR" : "VALIDATION_ERROR")
        const error = new ApiError(response.status, code, messageFor(code), payload.error?.fields, payload.meta?.requestId, payload.error?.retryAfterSeconds, payload.error?.message)
        if (["SESSION_EXPIRED", "AUTH_REQUIRED", "ACCOUNT_RESTRICTED"].includes(code)) listeners.forEach(listener => listener(error))
        throw error
    }
    return { data: payload.data as T, nextCursor: payload.meta?.nextCursor ?? null }
}

export const api = {
    get: async <T>(path: string, signal?: AbortSignal) => (await request<T>("GET", path, { signal })).data,
    page: async <T>(path: string, signal?: AbortSignal): Promise<Page<T>> => {
        const result = await request<{ items: T[] }>("GET", path, { signal })
        return { items: result.data.items, nextCursor: result.nextCursor }
    },
    post: async <T>(path: string, body: unknown = {}, options: Omit<RequestOptions, "body"> = {}) => (await request<T>("POST", path, { ...options, body })).data,
    put: async <T>(path: string, body: unknown) => (await request<T>("PUT", path, { body })).data,
    patch: async <T>(path: string, body: unknown = {}, options: Omit<RequestOptions, "body"> = {}) => (await request<T>("PATCH", path, { ...options, body })).data,
    delete: async <T>(path: string) => (await request<T>("DELETE", path)).data,
    upload: async <T>(path: string, form: FormData, idempotencyKey: string) => (await request<T>("POST", path, { form, idempotencyKey })).data
}

// Downloads a binary response (for example an export ZIP) and saves it with
// the name from Content-Disposition. Errors arrive as the usual envelope.
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
    let response: Response
    try {
        response = await fetch(path, { headers: { "X-Requested-With": "mingrove" }, credentials: "same-origin", cache: "no-store" })
    } catch {
        throw new ApiError(0, "SERVICE_UNAVAILABLE", messageFor("SERVICE_UNAVAILABLE"), undefined, undefined)
    }
    if (!response.ok) {
        let payload: { error?: { code?: string; message?: string; fields?: Record<string, string> }; meta?: { requestId?: string } } = {}
        try {
            payload = await response.json()
        } catch {
            payload = {}
        }
        const code = payload.error?.code ?? "INTERNAL_ERROR"
        const error = new ApiError(response.status, code, messageFor(code), payload.error?.fields, payload.meta?.requestId, undefined, payload.error?.message)
        if (["SESSION_EXPIRED", "AUTH_REQUIRED", "ACCOUNT_RESTRICTED"].includes(code)) listeners.forEach(listener => listener(error))
        throw error
    }
    const blob = await response.blob()
    const disposition = response.headers.get("Content-Disposition") ?? ""
    const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? fallbackName
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = name
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function withCursor(path: string, cursor: string | null | undefined) {
    if (!cursor) return path
    return `${path}${path.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(cursor)}`
}

export function newIdempotencyKey() {
    return crypto.randomUUID()
}
