import { z } from "zod"
import { codePointLength, hasForbiddenCharacters, isReservedHandle, normalizeEmail } from "./text"

// Zod building blocks matching the OpenAPI schemas (MINGROVE section 5,
// "Interface protocol"). Objects are strict: unexpected fields are refused.

export const MAX_ID = 2_147_483_647

export const idNumber = z.number().int().min(1).max(MAX_ID)

// Path and query IDs arrive as strings: base-10, no sign, no leading zero.
export const idString = z.string().regex(/^[1-9][0-9]{0,9}$/, "Use a positive whole number.")
    .transform(Number).pipe(z.number().max(MAX_ID, "Too large."))

export const uuid = z.uuid().transform(value => value.toLowerCase())

export const token43 = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "Invalid token.")

export const email = z.string().max(254).transform(normalizeEmail).pipe(z.email("Enter a valid email address.").max(254))

export const handle = z.string().trim().toLowerCase()
    .regex(/^[a-z0-9_]{3,30}$/, "Use 3–30 lowercase letters, digits or underscores.")
    .refine(value => !isReservedHandle(value), "This handle is reserved.")

export function text(options: { min?: number; max: number; multiline?: boolean; trim?: boolean }) {
    const { min = 1, max, multiline = false, trim = true } = options
    return z.string().max(max * 4 + 16)
        .transform(value => (trim ? value.trim() : value))
        .refine(value => !hasForbiddenCharacters(value, multiline), "Remove control characters.")
        .refine(value => codePointLength(value) >= min, min === 1 ? "Required." : `Use at least ${min} characters.`)
        .refine(value => codePointLength(value) <= max, `Use at most ${max} characters.`)
}

export const displayName = text({ min: 1, max: 60 })
export const bio = text({ min: 0, max: 200, multiline: true })
export const postContent = text({ min: 1, max: 280, multiline: true })
export const commentContent = text({ min: 1, max: 220, multiline: true })
export const altText = text({ min: 1, max: 300 })

// Passwords are verified exactly as received: no trimming or case change.
export const newPassword = z.string()
    .refine(value => Buffer.byteLength(value, "utf8") <= 1024, "Too long.")
    .refine(value => codePointLength(value) >= 15, "Use at least 15 characters.")
    .refine(value => codePointLength(value) <= 128, "Use at most 128 characters.")

export const anyPassword = z.string().min(1, "Required.").refine(value => Buffer.byteLength(value, "utf8") <= 1024, "Too long.")

export const totpCode = z.string().regex(/^[0-9]{6}$/, "Enter the six-digit code.")

export const cursor = z.string().max(512)

export const limit = (max = 50, fallback = 20) =>
    z.string().regex(/^[1-9][0-9]{0,2}$/, "Use a whole number.").transform(Number)
        .pipe(z.number().int().min(1).max(max)).optional().transform(value => value ?? fallback)

export const optionalLimit = (max = 50) =>
    z.string().regex(/^[1-9][0-9]{0,2}$/, "Use a whole number.").transform(Number).pipe(z.number().int().min(1).max(max)).optional()

export const pageQuery = z.strictObject({ cursor: cursor.optional(), limit: limit() })

export const emptyBody = z.strictObject({})

export const idParams = z.strictObject({ id: idString })
export const uuidParams = z.strictObject({ id: uuid })

export const instant = z.iso.datetime({ offset: true }).transform(value => new Date(value))
