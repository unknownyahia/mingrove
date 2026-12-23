import { type DomainErrorCode, statusFor } from "../contracts/errors"

export interface AppErrorOptions {
    message?: string
    fields?: Record<string, string>
    retryAfterSeconds?: number
    cause?: unknown
}

// A typed application error. Services throw it; the API wrapper maps it to the
// HTTP status and envelope defined by the contract.
export class AppError extends Error {
    readonly code: DomainErrorCode
    readonly status: number
    readonly fields?: Record<string, string>
    readonly retryAfterSeconds?: number

    constructor(code: DomainErrorCode, options: AppErrorOptions = {}) {
        super(options.message ?? code, { cause: options.cause })
        this.name = "AppError"
        this.code = code
        this.status = statusFor(code)
        this.fields = options.fields
        this.retryAfterSeconds = options.retryAfterSeconds
    }
}

export function fail(code: DomainErrorCode, options?: AppErrorOptions): never {
    throw new AppError(code, options)
}

export function isAppError(error: unknown): error is AppError {
    return error instanceof AppError
}

// Generic, sanitized messages returned in the envelope. Members see the fixed
// message for the code (x-user-messages); these are for API consumers.
export const GENERIC_MESSAGES: Record<DomainErrorCode, string> = {
    VALIDATION_ERROR: "The request is invalid.",
    TOKEN_INVALID: "The token is invalid or expired.",
    INVITE_INVALID: "The invitation is invalid.",
    AUTH_REQUIRED: "Authentication is required.",
    SESSION_EXPIRED: "The session has expired.",
    INVALID_CREDENTIALS: "The credentials did not match.",
    FORBIDDEN: "The operation is not permitted.",
    ACCOUNT_RESTRICTED: "The account cannot perform this operation.",
    MFA_REQUIRED: "Multi-factor authentication is required.",
    REAUTH_REQUIRED: "Recent authentication is required.",
    CSRF_INVALID: "The request token is invalid.",
    NOT_FOUND: "The resource is not available.",
    METHOD_NOT_ALLOWED: "The method is not allowed.",
    CONFLICT: "The request conflicts with the current state.",
    STALE_VERSION: "The resource changed since it was read.",
    IDEMPOTENCY_CONFLICT: "The idempotency key was used with a different request.",
    OPERATION_PENDING: "The operation is still pending.",
    EXPORT_TOO_LARGE: "The export exceeds the size limit.",
    PAYLOAD_TOO_LARGE: "The payload is too large.",
    UNSUPPORTED_MEDIA: "The media type is not supported.",
    RATE_LIMITED: "Too many requests.",
    QUOTA_EXCEEDED: "The quota has been reached.",
    INTERNAL_ERROR: "An internal error occurred.",
    FEATURE_PAUSED: "The feature is paused.",
    SERVICE_UNAVAILABLE: "The service is unavailable."
}
