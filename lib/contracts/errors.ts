// Client-safe error vocabulary. The codes, HTTP statuses and member-facing
// messages come from the OpenAPI contract (x-error-status, x-user-messages).
import { ERROR_STATUS, USER_MESSAGES } from "../api/contract.generated"

export type DomainErrorCode = keyof typeof ERROR_STATUS

export const DOMAIN_ERROR_CODES = Object.keys(ERROR_STATUS) as DomainErrorCode[]

export function statusFor(code: DomainErrorCode): number {
    return ERROR_STATUS[code]
}

export function userMessageFor(code: string | undefined | null): string {
    if (code && code in USER_MESSAGES) return USER_MESSAGES[code as DomainErrorCode]
    return USER_MESSAGES.INTERNAL_ERROR
}

export function isDomainErrorCode(value: unknown): value is DomainErrorCode {
    return typeof value === "string" && value in ERROR_STATUS
}

export interface ErrorEnvelope {
    error: { code: DomainErrorCode; message: string; fields?: Record<string, string> }
    meta: { requestId: string }
}

export interface SuccessEnvelope<T> {
    data: T
    meta: { requestId: string; nextCursor?: string | null }
}
