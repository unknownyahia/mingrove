// Text normalization shared by validation, services and the importer
// (MINGROVE section 3, "Identity and timestamp conventions").

export function normalizeEmail(value: string): string {
    return value.trim().toLowerCase()
}

export function normalizeHandle(value: string): string {
    return value.trim().toLowerCase()
}

export function codePointLength(value: string): number {
    let count = 0
    for (const _ of value) count++
    return count
}

export function sliceCodePoints(value: string, max: number): string {
    return Array.from(value).slice(0, max).join("")
}

// C0 controls except tab and newline (and carriage return in multi-line text), DEL,
// C1 controls, and bidirectional overrides that can disguise text.
const SINGLE_LINE_FORBIDDEN = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u
const MULTI_LINE_FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u

export function hasForbiddenCharacters(value: string, multiline: boolean): boolean {
    return (multiline ? MULTI_LINE_FORBIDDEN : SINGLE_LINE_FORBIDDEN).test(value)
}

export const RESERVED_HANDLE_PREFIXES = ["restored_", "legacy_"]

export function isReservedHandle(handle: string): boolean {
    return RESERVED_HANDLE_PREFIXES.some(prefix => handle.startsWith(prefix))
}

// Literal, case-insensitive substring matching for LIKE patterns.
export function escapeLike(value: string): string {
    return value.replace(/[\\%_]/g, character => `\\${character}`)
}
