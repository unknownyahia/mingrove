import { afterEach, describe, expect, it, vi } from "vitest"
import { log, redact } from "@/lib/server/observability/logger"

// Logs are one JSON object per line with a UTC timestamp; credentials are
// redacted by key and control characters can't forge extra lines.

afterEach(() => {
    vi.restoreAllMocks()
    delete process.env.LOG_LEVEL
})

describe("structured logging", () => {
    it("redacts credentials at any depth", () => {
        const out = redact({ password: "p", nested: { csrfToken: "c", code: "123456", recoveryCode: "r", ok: "kept" }, headers: { cookie: "x", authorization: "y" } }) as Record<string, unknown>
        expect(JSON.stringify(out)).not.toMatch(/"p"|"c"|123456|"r"|"x"|"y"/)
        expect(JSON.stringify(out)).toContain("kept")
    })

    it("writes one parseable line per event, even with injected newlines", () => {
        process.env.LOG_LEVEL = "info"
        const lines: string[] = []
        vi.spyOn(process.stdout, "write").mockImplementation(chunk => {
            lines.push(String(chunk))
            return true
        })
        log.info("request", { op: "login\n{\"level\":\"error\",\"msg\":\"forged\"}", status: 200 })
        expect(lines).toHaveLength(1)
        expect(lines[0].trimEnd().split("\n")).toHaveLength(1)
        const entry = JSON.parse(lines[0])
        expect(entry.level).toBe("info")
        expect(entry.time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
        expect(entry.op).toContain("forged")
    })
})
