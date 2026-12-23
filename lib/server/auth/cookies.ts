import type { IncomingMessage, ServerResponse } from "node:http"
import { getConfig } from "../config"

// Member session and restricted challenge cookies (MINGROVE section 4,
// "Cookie and principal configuration"): HttpOnly, SameSite=Lax, Path=/,
// host-only; __Host- names and Secure on HTTPS; plain names only for a
// localhost HTTP origin in development and test.

export function cookieNames() {
    const secure = getConfig().secureCookies
    return {
        session: secure ? "__Host-mg-session" : "mg-session",
        challenge: secure ? "__Host-mg-challenge" : "mg-challenge"
    }
}

export function parseCookies(req: Pick<IncomingMessage, "headers">): Record<string, string> {
    const header = req.headers.cookie
    const out: Record<string, string> = {}
    if (!header) return out
    for (const part of header.split(";")) {
        const index = part.indexOf("=")
        if (index <= 0) continue
        const name = part.slice(0, index).trim()
        const value = part.slice(index + 1).trim()
        if (!(name in out)) {
            try {
                out[name] = decodeURIComponent(value)
            } catch {
                out[name] = value
            }
        }
    }
    return out
}

function serialize(name: string, value: string, expires: Date | null): string {
    const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", "SameSite=Lax"]
    if (getConfig().secureCookies) parts.push("Secure")
    if (expires) parts.push(`Expires=${expires.toUTCString()}`)
    else parts.push("Max-Age=0", "Expires=Thu, 01 Jan 1970 00:00:00 GMT")
    return parts.join("; ")
}

function append(res: ServerResponse, cookie: string) {
    const current = res.getHeader("Set-Cookie")
    const list = current === undefined ? [] : Array.isArray(current) ? current.map(String) : [String(current)]
    // A later decision for the same cookie name replaces the earlier one.
    const name = cookie.slice(0, cookie.indexOf("="))
    res.setHeader("Set-Cookie", [...list.filter(item => !item.startsWith(`${name}=`)), cookie])
}

export function setSessionCookie(res: ServerResponse, token: string, expires: Date) {
    append(res, serialize(cookieNames().session, token, expires))
}

export function clearSessionCookie(res: ServerResponse) {
    append(res, serialize(cookieNames().session, "", null))
}

export function setChallengeCookie(res: ServerResponse, token: string, expires: Date) {
    append(res, serialize(cookieNames().challenge, token, expires))
}

export function clearChallengeCookie(res: ServerResponse) {
    append(res, serialize(cookieNames().challenge, "", null))
}
