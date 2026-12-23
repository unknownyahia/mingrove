
// Structured JSON logs with redaction (MINGROVE section 9, "Health, logging and
// failure behavior"). Never log passwords, tokens, codes, cookies or raw headers.

type Level = "debug" | "info" | "warn" | "error"
const ORDER: Record<Level | "silent", number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 }
const REDACT = /pass(word)?|secret|token|cookie|authorization|csrf|recovery|^code$|otp|digest|^key$|keyring|provisioning/i

function threshold(): number {
    const level = (process.env.LOG_LEVEL ?? "info") as Level | "silent"
    return ORDER[level] ?? ORDER.info
}

export function redact(value: unknown, depth = 0): unknown {
    if (value === null || value === undefined) return value
    if (depth > 4) return "[depth]"
    if (value instanceof Error) return { name: value.name, message: value.message }
    if (Buffer.isBuffer(value)) return "[bytes]"
    if (Array.isArray(value)) return value.slice(0, 20).map(item => redact(item, depth + 1))
    if (typeof value === "bigint") return value.toString()
    if (typeof value === "object") {
        const out: Record<string, unknown> = {}
        for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
            out[key] = REDACT.test(key) ? "[redacted]" : redact(inner, depth + 1)
        }
        return out
    }
    if (typeof value === "string" && value.length > 500) return value.slice(0, 500) + "…"
    return value
}

function write(level: Level, message: string, fields?: Record<string, unknown>) {
    if (ORDER[level] < threshold()) return
    const line = JSON.stringify({ level, time: new Date().toISOString(), msg: message, ...(redact(fields ?? {}) as object) })
    if (level === "error" || level === "warn") process.stderr.write(line + "\n")
    else process.stdout.write(line + "\n")
}

export const log = {
    debug: (message: string, fields?: Record<string, unknown>) => write("debug", message, fields),
    info: (message: string, fields?: Record<string, unknown>) => write("info", message, fields),
    warn: (message: string, fields?: Record<string, unknown>) => write("warn", message, fields),
    error: (message: string, fields?: Record<string, unknown>) => write("error", message, fields),
    // Operational alerts are error logs with a stable alert name for the monitor.
    alert: (alert: string, fields?: Record<string, unknown>) => write("error", `ALERT ${alert}`, { alert, ...fields })
}
