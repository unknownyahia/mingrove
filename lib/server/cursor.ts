import { getConfig } from "./config"
import { hmac, safeEqual } from "./crypto"
import { AppError } from "./errors"

// Signed, versioned list cursors (MINGROVE section 5, "Pagination and
// filtering"). The payload names the list, a fingerprint of the normalized
// filters, the viewer scope and the last row's sort values. The signature
// prevents tampering; permissions are still evaluated on every request.

export type SortValue = string | number

interface CursorPayload {
    v: 1
    k: string
    f: string
    s: string
    p: SortValue[]
}

export interface CursorScope {
    kind: string
    filter: string
    viewer: string
}

export function encodeCursor(scope: CursorScope, position: SortValue[]): string {
    const payload: CursorPayload = { v: 1, k: scope.kind, f: scope.filter, s: scope.viewer, p: position }
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
    const signature = hmac(getConfig().CURSOR_HMAC_KEY, `cursor:${body}`).subarray(0, 16).toString("base64url")
    return `${body}.${signature}`
}

export function decodeCursor(cursor: string | undefined | null, scope: CursorScope, arity: number): SortValue[] | null {
    if (!cursor) return null
    const invalid = () => new AppError("VALIDATION_ERROR", { fields: { cursor: "Invalid cursor." } })
    if (cursor.length > 600) throw invalid()
    const [body, signature, extra] = cursor.split(".")
    if (!body || !signature || extra !== undefined) throw invalid()
    const expected = hmac(getConfig().CURSOR_HMAC_KEY, `cursor:${body}`).subarray(0, 16).toString("base64url")
    if (!safeEqual(expected, signature)) throw invalid()
    let payload: CursorPayload
    try {
        payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as CursorPayload
    } catch {
        throw invalid()
    }
    if (payload.v !== 1 || payload.k !== scope.kind || payload.f !== scope.filter || payload.s !== scope.viewer) throw invalid()
    if (!Array.isArray(payload.p) || payload.p.length !== arity) throw invalid()
    if (!payload.p.every(value => typeof value === "string" || typeof value === "number")) throw invalid()
    return payload.p
}

export const DEFAULT_LIMIT = 20
export const MAX_LIMIT = 50

// Query limit+1 and split: at most `limit` items and a continuation cursor
// when another eligible row exists.
export function pageOf<T>(rows: T[], limit: number, scope: CursorScope, positionOf: (row: T) => SortValue[]) {
    const items = rows.slice(0, limit)
    const nextCursor = rows.length > limit && items.length ? encodeCursor(scope, positionOf(items[items.length - 1])) : null
    return { items, nextCursor }
}
