import { describe, expect, it } from "vitest"
import { hmac, open, randomToken, safeEqual, seal, sha256Hex } from "@/lib/server/crypto"
import { decodeCursor, encodeCursor, pageOf } from "@/lib/server/cursor"
import { AppError } from "@/lib/server/errors"

const scope = { kind: "posts", filter: "scope=latest", viewer: "11111111-1111-4111-8111-111111111111" }

describe("crypto helpers", () => {
    it("creates URL-safe 256-bit tokens", () => {
        const token = randomToken()
        expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
        expect(randomToken()).not.toBe(token)
    })

    it("seals with AES-GCM bound to its associated data", () => {
        const key = Buffer.alloc(32, 7)
        const sealed = seal(key, Buffer.from("secret"), "aad:one")
        expect(open(key, sealed, "aad:one").toString()).toBe("secret")
        expect(() => open(key, sealed, "aad:two")).toThrow()
        const tampered = { ...sealed, ciphertext: Buffer.from(sealed.ciphertext).fill(0) }
        expect(() => open(key, tampered, "aad:one")).toThrow()
    })

    it("compares in constant time without throwing on length mismatch", () => {
        expect(safeEqual("abc", "abc")).toBe(true)
        expect(safeEqual("abc", "abcd")).toBe(false)
        expect(sha256Hex("mingrove")).toHaveLength(64)
        expect(hmac(Buffer.alloc(32), "x").length).toBe(32)
    })
})

describe("signed cursors", () => {
    it("round-trips a position for the same list, filter and viewer", () => {
        const cursor = encodeCursor(scope, ["2026-12-22T10:00:00.000Z", 42])
        expect(decodeCursor(cursor, scope, 2)).toEqual(["2026-12-22T10:00:00.000Z", 42])
        expect(decodeCursor(undefined, scope, 2)).toBeNull()
    })

    it("rejects tampering, another viewer, another filter or a wrong arity", () => {
        const cursor = encodeCursor(scope, ["2026-12-22T10:00:00.000Z", 42])
        const [body, signature] = cursor.split(".")
        const forged = Buffer.from(JSON.stringify({ v: 1, k: scope.kind, f: scope.filter, s: scope.viewer, p: ["x", 1] })).toString("base64url")
        const attempts = [
            `${forged}.${signature}`,
            `${body}.${signature}x`,
            `${body}.${signature}.extra`,
            "not-a-cursor"
        ]
        for (const attempt of attempts) expect(() => decodeCursor(attempt, scope, 2)).toThrow(AppError)
        expect(() => decodeCursor(cursor, { ...scope, viewer: "someone-else" }, 2)).toThrow(AppError)
        expect(() => decodeCursor(cursor, { ...scope, filter: "scope=following" }, 2)).toThrow(AppError)
        expect(() => decodeCursor(cursor, scope, 3)).toThrow(AppError)
    })

    it("pages with limit + 1 rows", () => {
        const rows = [1, 2, 3].map(id => ({ id }))
        const full = pageOf(rows, 2, scope, row => [row.id])
        expect(full.items).toHaveLength(2)
        expect(decodeCursor(full.nextCursor, scope, 1)).toEqual([2])
        expect(pageOf(rows, 3, scope, row => [row.id]).nextCursor).toBeNull()
    })
})
