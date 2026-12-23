import { getConfig } from "../config"
import { hmac, safeEqual } from "../crypto"

// CSRF tokens bound to a session or challenge credential: HMAC-SHA-256 with a
// dedicated key over a purpose-prefixed raw token. Returned by GET /api/auth/me,
// held in client memory, sent as X-CSRF-Token, compared in constant time.

export type CsrfBinding = "session" | "challenge"

export function csrfTokenFor(binding: CsrfBinding, rawCredential: string): string {
    return hmac(getConfig().CSRF_HMAC_KEY, `${binding}:${rawCredential}`).toString("base64url")
}

export function verifyCsrf(binding: CsrfBinding, rawCredential: string, presented: string | undefined | null): boolean {
    if (!presented || presented.length > 100) return false
    return safeEqual(csrfTokenFor(binding, rawCredential), presented)
}
