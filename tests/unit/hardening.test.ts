import { readdirSync, readFileSync, statSync } from "node:fs"
import type { ServerResponse } from "node:http"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { resetPasswordScreenForTests, screenPassword } from "@/lib/server/auth/password"
import { setSessionCookie } from "@/lib/server/auth/cookies"
import { resetConfigForTests } from "@/lib/server/config"
import { AppError } from "@/lib/server/errors"
import * as v from "@/lib/server/validation"

// Hardening checks that are cheapest as source scans and small unit tests
// (evidence for the ASVS matrix, docs/security/asvs-matrix.csv).

function sources(dir: string, pattern = /\.(ts|tsx|mjs)$/): string[] {
    return readdirSync(dir).flatMap(name => {
        const full = path.join(dir, name)
        return statSync(full).isDirectory() ? sources(full, pattern) : pattern.test(name) ? [full] : []
    })
}

const app = [...sources("lib"), ...sources("pages"), ...sources("components"), "proxy.ts"]
const server = sources("lib/server")

function offenders(files: string[], pattern: RegExp, allowed: string[] = []) {
    return files.filter(file => !allowed.includes(file) && pattern.test(readFileSync(file, "utf8")))
}

afterEach(() => {
    for (const key of ["APP_ENV", "APP_URL", "TRUSTED_PROXY_CIDRS", "PASSWORD_SCREEN_FILE"]) delete process.env[key]
    process.env.APP_ENV = "test"
    process.env.APP_URL = "http://localhost:3000"
    process.env.PASSWORD_SCREEN_FILE = "tests/fixtures/breached-passwords.txt.gz"
    resetConfigForTests()
    resetPasswordScreenForTests()
})

describe("source scans", () => {
    it("renders member text as text: no raw HTML outside the document's constant theme script", () => {
        expect(offenders(app, /dangerouslySetInnerHTML/, ["pages/_document.tsx"])).toEqual([])
    })

    it("never evaluates strings as code", () => {
        expect(offenders(app, /\beval\(|new Function\(|setTimeout\(\s*["'`]/)).toEqual([])
    })

    it("only uses parameterized SQL", () => {
        expect(offenders(server, /\$(queryRaw|executeRaw)Unsafe/)).toEqual([])
        // Prisma.raw is reserved for SQL identifiers chosen in code (policy.ts
        // also validates them); request data never reaches it.
        const raw = server.flatMap(file => [...readFileSync(file, "utf8").matchAll(/Prisma\.raw\(([^)]*)\)/g)].map(match => `${file}: ${match[1]}`))
        expect(raw.length).toBeGreaterThan(0)
        expect(raw.filter(call => /\b(input|query|body|params|req|ctx)\b/.test(call.split(": ")[1]))).toEqual([])
    })

    it("starts no operating-system commands from the server", () => {
        expect(offenders(server, /from "node:child_process"|require\("child_process"\)/)).toEqual([])
    })

    it("never disables TLS certificate checks", () => {
        expect(offenders([...server, ...sources("scripts")], /rejectUnauthorized:\s*false|NODE_TLS_REJECT_UNAUTHORIZED/)).toEqual([])
    })
})

describe("cookies on HTTPS (ASVS 3.3)", () => {
    it("use the __Host- prefix with Secure, HttpOnly and SameSite", () => {
        process.env.APP_ENV = "production"
        process.env.APP_URL = "https://mingrove.example"
        process.env.TRUSTED_PROXY_CIDRS = "172.16.0.0/12"
        resetConfigForTests()
        const headers: Record<string, unknown> = {}
        const res = { getHeader: (name: string) => headers[name], setHeader: (name: string, value: unknown) => { headers[name] = value } } as unknown as ServerResponse
        setSessionCookie(res, "opaque-token", new Date(Date.now() + 60_000))
        const cookie = String((headers["Set-Cookie"] as string[])[0])
        expect(cookie).toMatch(/^__Host-mg-session=/)
        for (const attribute of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"]) expect(cookie).toContain(attribute)
        expect(cookie).not.toMatch(/Domain=/i)
    })
})

describe("input handling", () => {
    it("rejects prototype keys in JSON bodies (strict schemas)", () => {
        const body = JSON.parse('{"__proto__": {"admin": true}, "limit": "5"}')
        expect(v.pageQuery.safeParse(body).success).toBe(false)
        expect(({} as Record<string, unknown>).admin).toBeUndefined()
    })

    it("fails closed when the breached-password list can't be read", () => {
        process.env.PASSWORD_SCREEN_FILE = "data/does-not-exist.txt.gz"
        resetConfigForTests()
        resetPasswordScreenForTests()
        let caught: unknown
        try {
            screenPassword("a perfectly long passphrase here", {})
        } catch (error) {
            caught = error
        }
        expect(caught).toBeInstanceOf(AppError)
        expect((caught as AppError).code).toBe("SERVICE_UNAVAILABLE")
    })
})
