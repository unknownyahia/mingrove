import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { ERROR_STATUS, OPERATIONS, USER_MESSAGES } from "@/lib/api/contract.generated"
import { accessRule } from "@/lib/server/auth/access"
import { isFeatureKey } from "@/lib/server/features"
import { isRateScope, RATE_RULES } from "@/lib/server/rateLimit"

// The generated contract and the server agree: every operation's access code,
// rate scope and feature is known, every error code has a status and a
// message, and every operation has a route file that names it.

const operations = Object.values(OPERATIONS)

function files(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const full = path.join(dir, name)
        return statSync(full).isDirectory() ? files(full) : [full]
    })
}

describe("contract wiring", () => {
    it("knows every access code, rate scope and feature", () => {
        for (const op of operations) {
            expect(() => accessRule(op.access), op.id).not.toThrow()
            for (const scope of op.rateLimits) expect(isRateScope(scope), `${op.id}: ${scope}`).toBe(true)
            if (op.feature) expect(isFeatureKey(op.feature), op.id).toBe(true)
        }
        expect(Object.keys(RATE_RULES).length).toBeGreaterThan(10)
    })

    it("maps every error code to a status and a user message", () => {
        for (const op of operations) {
            for (const code of op.errorCodes) {
                expect(ERROR_STATUS, `${op.id}: ${code}`).toHaveProperty(code)
                expect(USER_MESSAGES, `${op.id}: ${code}`).toHaveProperty(code)
            }
        }
    })

    it("has one route file per operation", () => {
        const sources = files("pages/api").map(file => readFileSync(file, "utf8")).join("\n")
        const missing = operations.filter(op => op.id !== "live" && op.id !== "ready" && !sources.includes(`op: "${op.id}"`))
        expect(missing.map(op => op.id)).toEqual([])
    })

    it("turns off the Next body parser on every API route", () => {
        for (const file of files("pages/api")) {
            const source = readFileSync(file, "utf8")
            if (file.includes(`${path.sep}health${path.sep}`)) continue
            expect(source, file).toContain("bodyParser: false")
        }
    })
})
