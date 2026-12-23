import type { AuthView } from "./types"

// Where an authentication state continues (mirrors lib/server/pages.ts).
export function routeForView(view: AuthView, next?: string | null): string {
    switch (view.state) {
        case "MEMBER":
            return safeNext(next) ?? "/"
        case "RESTRICTED":
            return "/account/status"
        case "CHALLENGE":
            return view.next === "VERIFY_EMAIL" ? "/auth/check-email" : view.next === "ENROLL_MFA" ? "/auth/mfa" : "/auth/challenge"
        default:
            return "/login"
    }
}

export function safeNext(value: unknown): string | null {
    if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\") || value.startsWith("/api/")) return null
    return value
}

// Reads a one-time value from the URL fragment and clears it from the address bar.
export function takeFragment(name: string): string | null {
    if (typeof window === "undefined") return null
    const params = new URLSearchParams(window.location.hash.slice(1))
    const value = params.get(name)
    if (value) window.history.replaceState(null, "", window.location.pathname + window.location.search)
    return value
}
