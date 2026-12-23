import { randomUUID } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import { z } from "zod"
import { OPERATIONS, type OperationContract, type OperationId } from "../../api/contract.generated"
import { accessRule } from "../auth/access"
import { authorize, type ChallengePrincipal, type Credentials, type MemberPrincipal, type Principal, readCredentials } from "../auth/principal"
import { getConfig } from "../config"
import { isRetryableDatabaseError, pgErrorCode, RetriesExhaustedError } from "../db/transaction"
import { AppError, GENERIC_MESSAGES, isAppError } from "../errors"
import { featureState, isFeatureKey } from "../features"
import { type IdempotencyContext, requestDigest } from "../idempotency"
import { log } from "../observability/logger"
import { admit, assertNotBlocked, isRateScope, RATE_RULES, type RateScope, recordFailure } from "../rateLimit"
import { clientIp, inCidr } from "./clientIp"
import { normalizeEmail } from "../text"
import type { DomainErrorCode } from "../../contracts/errors"

// The typed API wrapper (WP2; MINGROVE section 5). Every API route goes
// through it: method, origin, content type, principal, CSRF, feature control,
// strict validation, rate limits, idempotency, the service call and the
// contract envelope. It uses plain Node request/response primitives so the same
// handler runs under Next.js and the in-process test server.

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export const STREAMED = Symbol("streamed")

export interface JsonResult<T = unknown> {
    status?: number
    data: T
    nextCursor?: string | null
}

export type RouteResult = JsonResult | typeof STREAMED

export interface RouteContext<B, Q, P> {
    req: IncomingMessage
    res: ServerResponse
    op: OperationContract
    requestId: string
    ip: string
    userAgent: string | undefined
    principal: Principal
    // Both cookies as resolved for this request (null for public operations).
    credentials: Credentials | null
    body: B
    query: Q
    params: P
    member(): MemberPrincipal
    challenge(): ChallengePrincipal
    // UUID from the Idempotency-Key header, bound to the member, route and the
    // canonical input (validated params and body unless input is given).
    idempotency(input?: unknown): IdempotencyContext
}

type SubjectResolver<B, Q, P> = (ctx: RouteContext<B, Q, P>) => string | null

export interface RouteSpec<B = unknown, Q = unknown, P = unknown> {
    op: OperationId
    body?: z.ZodType<B>
    query?: z.ZodType<Q>
    params?: z.ZodType<P>
    // The handler reads the request body itself (multipart upload).
    rawBody?: boolean
    maxBodyBytes?: number
    rateSubjects?: Partial<Record<RateScope, SubjectResolver<B, Q, P>>>
    // Scopes the service enforces itself because the subject is only known there.
    deferRateLimits?: RateScope[]
    // Called after a failure-counting scope recorded a failure (count is the new total).
    onRateFailure?: (ctx: RouteContext<B, Q, P>, scope: RateScope, count: number) => Promise<void>
    handle: (ctx: RouteContext<B, Q, P>) => Promise<RouteResult>
}

// Loosely typed so heterogeneous specs can share one map; `spec()` keeps each typed.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySpec = RouteSpec<any, any, any>

export function spec<B = undefined, Q = undefined, P = undefined>(definition: RouteSpec<B, Q, P>): RouteSpec<B, Q, P> {
    return definition
}

const DEFAULT_MAX_BODY = 16 * 1024
const FAILURE_SCOPES = new Set<RateScope>(Object.entries(RATE_RULES).filter(([, rule]) => rule.counts === "failures").map(([scope]) => scope as RateScope))

// Test hook: error codes returned that the operation's contract does not list.
export const contractViolations: Array<{ op: string; code: string }> = []

function pathRegex(path: string): { regex: RegExp; names: string[] } {
    const names: string[] = []
    const pattern = path.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\\?\{(\w+)\\?\}|\{(\w+)\}/g, (_match, a, b) => {
        names.push(a ?? b)
        return "([^/]+)"
    })
    return { regex: new RegExp(`^${pattern}/?$`), names }
}

function setBaseHeaders(res: ServerResponse, requestId: string) {
    res.setHeader("X-Request-Id", requestId)
    res.setHeader("Cache-Control", "private, no-store")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("X-Frame-Options", "DENY")
    res.setHeader("Referrer-Policy", "no-referrer")
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin")
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    // HSTS whenever the application is served over HTTPS (Caddy sets it too).
    if (getConfig().appOrigin.startsWith("https://")) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
}

export function sendJson(res: ServerResponse, status: number, payload: unknown) {
    if (res.headersSent) return
    const body = JSON.stringify(payload)
    res.statusCode = status
    res.setHeader("Content-Type", "application/json; charset=utf-8")
    res.setHeader("Content-Length", Buffer.byteLength(body))
    res.end(body)
}

function requestIdFor(req: IncomingMessage): string {
    const incoming = req.headers["x-request-id"]
    const peer = req.socket?.remoteAddress ?? ""
    const trusted = getConfig().trustedProxyCidrs
    if (typeof incoming === "string" && /^[A-Za-z0-9-]{8,64}$/.test(incoming) && trusted.some(cidr => inCidr(peer, cidr))) {
        return incoming
    }
    return randomUUID()
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
    const declared = Number(req.headers["content-length"] ?? "0")
    if (Number.isFinite(declared) && declared > limit) throw new AppError("PAYLOAD_TOO_LARGE")
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += buffer.length
        if (size > limit) throw new AppError("PAYLOAD_TOO_LARGE")
        chunks.push(buffer)
    }
    return Buffer.concat(chunks)
}

function isJsonContentType(value: string | undefined): boolean {
    if (!value) return false
    const [type, ...params] = value.split(";").map(part => part.trim().toLowerCase())
    if (type !== "application/json") return false
    return params.every(param => !param.startsWith("charset=") || param === "charset=utf-8")
}

function headerValue(req: IncomingMessage, name: string): string | undefined {
    const value = req.headers[name]
    return Array.isArray(value) ? value[0] : value
}

function originOf(req: IncomingMessage): string | null {
    const origin = headerValue(req, "origin")
    if (origin && origin !== "null") return origin
    const referer = headerValue(req, "referer")
    if (referer) {
        try {
            return new URL(referer).origin
        } catch {
            return null
        }
    }
    return null
}

function zodFields(error: z.ZodError, prefix?: string): Record<string, string> {
    const fields: Record<string, string> = {}
    for (const issue of error.issues) {
        const path = [prefix, ...issue.path.map(String)].filter(Boolean).join(".") || prefix || "request"
        if (!(path in fields)) fields[path] = issue.message
    }
    return fields
}

function parseQuery(url: URL): Record<string, string> {
    const out: Record<string, string> = {}
    const seen = new Set<string>()
    for (const [key, value] of url.searchParams) {
        if (seen.has(key)) throw new AppError("VALIDATION_ERROR", { fields: { [key]: "Repeated parameter." } })
        seen.add(key)
        out[key] = value
    }
    return out
}

function mapUnknownError(error: unknown): AppError {
    if (isAppError(error)) return error
    if (error instanceof RetriesExhaustedError) return new AppError("CONFLICT", { cause: error })
    const code = pgErrorCode(error)
    const prismaCode = (error as { code?: unknown })?.code
    if (prismaCode === "P2002" || code === "23505") return new AppError("CONFLICT", { cause: error })
    if (prismaCode === "P2025") return new AppError("NOT_FOUND", { cause: error })
    if (isRetryableDatabaseError(error)) return new AppError("CONFLICT", { cause: error })
    if (prismaCode === "P1001" || prismaCode === "P1002" || prismaCode === "P2024" || code === "57P01" || code === "57P03"
        || code === "08006" || code === "08001" || code === "53300" || code === "57014"
        || /ECONNREFUSED|ETIMEDOUT|Connection terminated|timeout exceeded when trying to connect/i.test(String((error as Error)?.message ?? ""))) {
        return new AppError("SERVICE_UNAVAILABLE", { cause: error })
    }
    return new AppError("INTERNAL_ERROR", { cause: error })
}

function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms))
}

export function route(specs: Partial<Record<HttpMethod, AnySpec>>) {
    const compiled = Object.entries(specs).map(([method, definition]) => {
        const op = OPERATIONS[definition!.op] as OperationContract
        if (op.method !== method) throw new Error(`Route method ${method} does not match ${op.id} (${op.method})`)
        for (const scope of op.rateLimits) {
            if (!isRateScope(scope)) throw new Error(`Unknown rate-limit scope ${scope} in ${op.id}`)
        }
        accessRule(op.access)
        return { method: method as HttpMethod, op, spec: definition!, path: pathRegex(op.path) }
    })
    const allow = compiled.map(entry => entry.method).join(", ")

    return async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const started = Date.now()
        const requestId = requestIdFor(req)
        setBaseHeaders(res, requestId)
        const entry = compiled.find(candidate => candidate.method === req.method)
        let principal: Principal = { kind: "anonymous" }
        let opId = "unknown"
        const failureScopes: Array<{ scope: RateScope; subject: string }> = []
        let context: RouteContext<unknown, unknown, unknown> | null = null
        try {
            if (!entry) {
                res.setHeader("Allow", allow)
                throw new AppError("METHOD_NOT_ALLOWED")
            }
            const { op, spec: definition } = entry
            opId = op.id
            const config = getConfig()
            const url = new URL(req.url ?? "/", "http://internal")
            const match = entry.path.regex.exec(url.pathname)
            if (!match) throw new AppError("NOT_FOUND")
            const rawParams: Record<string, string> = {}
            entry.path.names.forEach((name, index) => {
                try {
                    rawParams[name] = decodeURIComponent(match[index + 1])
                } catch {
                    rawParams[name] = match[index + 1]
                }
            })
            const unsafe = req.method !== "GET"

            // Origin checks: pre-authentication mutations need the trusted origin
            // and the application header; any other mutation from a foreign
            // origin is refused before credentials are used.
            if (unsafe) {
                const origin = originOf(req)
                if (op.preauthOrigin) {
                    if (origin !== config.appOrigin || headerValue(req, "x-requested-with") !== "mingrove") {
                        throw new AppError("VALIDATION_ERROR", { fields: { request: "Missing or untrusted request origin." } })
                    }
                } else if (origin && origin !== config.appOrigin) {
                    throw new AppError(op.csrf ? "CSRF_INVALID" : "FORBIDDEN")
                }
            }

            // Body.
            let rawBody: unknown = undefined
            if (definition.body && !definition.rawBody) {
                if (!isJsonContentType(headerValue(req, "content-type"))) throw new AppError("UNSUPPORTED_MEDIA")
                const buffer = await readBody(req, definition.maxBodyBytes ?? DEFAULT_MAX_BODY)
                if (buffer.length === 0) rawBody = {}
                else {
                    try {
                        rawBody = JSON.parse(buffer.toString("utf8"))
                    } catch {
                        throw new AppError("VALIDATION_ERROR", { fields: { body: "Malformed JSON." } })
                    }
                }
            } else if (unsafe && !definition.rawBody) {
                const length = Number(headerValue(req, "content-length") ?? "0")
                if (length > DEFAULT_MAX_BODY) throw new AppError("PAYLOAD_TOO_LARGE")
                // Drain an unexpected small body so the connection stays usable.
                for await (const _chunk of req) { /* discard */ }
            }

            // Principal and CSRF.
            const rule = accessRule(op.access)
            const credentials = rule.type === "public" ? null : await readCredentials(req, res)
            principal = credentials
                ? authorize(rule, credentials, { csrfRequired: op.csrf && unsafe, presentedCsrf: headerValue(req, "x-csrf-token") })
                : { kind: "anonymous" }

            // Feature control.
            if (op.feature && isFeatureKey(op.feature)) {
                const state = await featureState(op.feature)
                if (!state.effectiveEnabled) throw new AppError("FEATURE_PAUSED")
            }

            // Validation.
            const parse = <T>(schema: z.ZodType<T> | undefined, value: unknown, prefix: string): T => {
                if (!schema) return undefined as T
                const result = schema.safeParse(value)
                if (!result.success) throw new AppError("VALIDATION_ERROR", { fields: zodFields(result.error, prefix) })
                return result.data
            }
            const params = parse(definition.params, rawParams, "")
            const queryInput = parseQuery(url)
            if (!definition.query && Object.keys(queryInput).length > 0) {
                throw new AppError("VALIDATION_ERROR", { fields: { query: "Unexpected query parameters." } })
            }
            const query = parse(definition.query, queryInput, "")
            const body = parse(definition.body, rawBody, "")

            const ip = clientIp(req)
            const ctx: RouteContext<unknown, unknown, unknown> = {
                req, res, op, requestId, ip, userAgent: headerValue(req, "user-agent"), principal, credentials, body, query, params,
                member() {
                    if (principal.kind !== "member") throw new AppError("AUTH_REQUIRED")
                    return principal
                },
                challenge() {
                    if (principal.kind !== "challenge") throw new AppError("AUTH_REQUIRED")
                    return principal
                },
                idempotency(input?: unknown) {
                    if (!op.idempotencyKey) throw new Error(`${op.id} does not take an Idempotency-Key`)
                    const key = headerValue(req, "idempotency-key") ?? ""
                    if (!z.uuid().safeParse(key).success) {
                        throw new AppError("VALIDATION_ERROR", { fields: { "Idempotency-Key": "Send one UUID per submission." } })
                    }
                    if (principal.kind !== "member") throw new AppError("AUTH_REQUIRED")
                    return {
                        userId: principal.user.id,
                        route: op.id,
                        key: key.toLowerCase(),
                        digest: requestDigest(input === undefined ? { params, body } : input)
                    }
                }
            }

            context = ctx
            // Idempotency-Key presence is checked before any counter is spent.
            if (op.idempotencyKey && !definition.rawBody) ctx.idempotency()

            // Rate limits.
            const scopes = [...op.rateLimits] as RateScope[]
            if (req.method === "GET" && principal.kind === "member" && !scopes.some(scope => RATE_RULES[scope].subject === "member")) {
                scopes.push("read.member")
            }
            for (const scope of scopes) {
                if (definition.deferRateLimits?.includes(scope)) continue
                const subject = definition.rateSubjects?.[scope]?.(ctx) ?? defaultSubject(scope, ctx)
                if (subject === null) throw new Error(`No rate-limit subject for ${scope} in ${op.id}`)
                if (FAILURE_SCOPES.has(scope)) {
                    await assertNotBlocked(scope, subject)
                    failureScopes.push({ scope, subject })
                } else {
                    await admit(scope, subject)
                }
            }

            const result = await definition.handle(ctx)
            if (result === STREAMED) return logAccess(opId, requestId, res.statusCode, started, principal)
            // The primary success status: 201 or 202 where the operation creates or accepts work.
            const declared = op.successStatuses as readonly number[]
            const status = result.status ?? (declared.includes(201) ? 201 : declared.includes(202) ? 202 : 200)
            const meta: Record<string, unknown> = { requestId }
            if (result.nextCursor !== undefined) meta.nextCursor = result.nextCursor
            sendJson(res, status, { data: result.data, meta })
            logAccess(opId, requestId, status, started, principal)
        } catch (thrown) {
            const error = mapUnknownError(thrown)
            if (error.code === "INVALID_CREDENTIALS" && failureScopes.length) {
                let accountFailures = 0
                for (const { scope, subject } of failureScopes) {
                    const count = await recordFailure(scope, subject).catch(() => 0)
                    if (scope === "auth.password.account") accountFailures = count
                    if (context && entry?.spec.onRateFailure) {
                        await entry.spec.onRateFailure(context, scope, count).catch(hookError => log.warn("rate failure hook failed", { error: hookError }))
                    }
                }
                // After the third failed password for an account in a window, delay the answer.
                if (accountFailures >= 3) await sleep(1000)
            }
            if (error.code === "INTERNAL_ERROR" || error.code === "SERVICE_UNAVAILABLE") {
                log.error("request failed", { requestId, op: opId, code: error.code, cause: error.cause ?? thrown })
            }
            const op = entry?.op
            if (op && !(op.errorCodes as readonly string[]).includes(error.code) && error.code !== "METHOD_NOT_ALLOWED") {
                contractViolations.push({ op: op.id, code: error.code })
                log.warn("error code outside the operation contract", { op: op.id, code: error.code })
            }
            if (error.retryAfterSeconds) res.setHeader("Retry-After", String(error.retryAfterSeconds))
            const payload: { error: Record<string, unknown>; meta: { requestId: string } } = {
                error: { code: error.code, message: safeMessage(error) },
                meta: { requestId }
            }
            if (error.fields && Object.keys(error.fields).length) payload.error.fields = error.fields
            if (error.retryAfterSeconds) payload.error.retryAfterSeconds = error.retryAfterSeconds
            if (res.headersSent) {
                res.destroy()
            } else {
                sendJson(res, error.status, payload)
            }
            logAccess(opId, requestId, error.status, started, principal, error.code)
        }
    }
}

// Messages are generic unless a service deliberately supplied safe text
// (for example the factor-recovery date on CONFLICT).
function safeMessage(error: AppError): string {
    const generic = GENERIC_MESSAGES[error.code]
    if (!error.message || error.message === error.code) return generic
    if (error.code === "INTERNAL_ERROR" || error.code === "SERVICE_UNAVAILABLE") return generic
    return error.message
}

function defaultSubject(scope: RateScope, ctx: RouteContext<unknown, unknown, unknown>): string | null {
    const rule = RATE_RULES[scope]
    const principal = ctx.principal
    const user = principal.kind === "member" || principal.kind === "challenge" ? principal.user : null
    switch (rule.subject) {
        case "ip":
            return ctx.ip
        case "member":
            return principal.kind === "member" ? principal.user.identityKey : null
        case "email": {
            const email = (ctx.body as { email?: unknown } | undefined)?.email
            return typeof email === "string" ? normalizeEmail(email) : user ? normalizeEmail(user.email) : null
        }
        case "account": {
            if (scope === "auth.password.account") {
                const email = (ctx.body as { email?: unknown } | undefined)?.email
                if (typeof email === "string") return normalizeEmail(email)
                return user ? normalizeEmail(user.email) : null
            }
            return user ? user.identityKey : null
        }
    }
}

function logAccess(op: string, requestId: string, status: number, started: number, principal: Principal, code?: DomainErrorCode) {
    const actor = principal.kind === "member" ? `member:${principal.user.id}` : principal.kind === "challenge" ? `challenge:${principal.user.id}` : "anonymous"
    log.info("request", { requestId, op, status, durationMs: Date.now() - started, actor, ...(code ? { errorCode: code } : {}) })
}

// Next.js API routes in this project parse their own bodies.
export const API_CONFIG = { api: { bodyParser: false } } as const
