import { describe, expect, it } from "vitest"
import { codePointLength, escapeLike, hasForbiddenCharacters, isReservedHandle, normalizeEmail, sliceCodePoints } from "@/lib/server/text"
import * as v from "@/lib/server/validation"

describe("text normalization (MINGROVE section 3)", () => {
    it("counts and slices by code point, not UTF-16 unit", () => {
        expect(codePointLength("🌿🌿")).toBe(2)
        expect("🌿🌿".length).toBe(4)
        expect(sliceCodePoints("أهلا🌿world", 5)).toBe("أهلا🌿")
    })

    it("normalizes email case and surrounding space", () => {
        expect(normalizeEmail("  Yahia@Example.COM ")).toBe("yahia@example.com")
    })

    it("rejects control and bidirectional override characters", () => {
        expect(hasForbiddenCharacters("plain text", false)).toBe(false)
        expect(hasForbiddenCharacters("line\nbreak", false)).toBe(true)
        expect(hasForbiddenCharacters("line\nbreak", true)).toBe(false)
        expect(hasForbiddenCharacters("abc\u202Eevil", true)).toBe(true)
        expect(hasForbiddenCharacters("bell\u0007", true)).toBe(true)
    })

    it("reserves importer handle prefixes", () => {
        expect(isReservedHandle("legacy_ana")).toBe(true)
        expect(isReservedHandle("restored_1")).toBe(true)
        expect(isReservedHandle("ana_legacy")).toBe(false)
    })

    it("escapes LIKE wildcards for literal matching", () => {
        expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\")
    })
})

describe("request validation", () => {
    it("accepts canonical positive identifiers only", () => {
        expect(v.idString.safeParse("42").success).toBe(true)
        for (const bad of ["0", "-1", "01", "1.5", "2147483648000", " 4"]) expect(v.idString.safeParse(bad).success, bad).toBe(false)
        expect(v.idNumber.safeParse(2_147_483_648).success).toBe(false)
    })

    it("validates handles and refuses reserved prefixes", () => {
        expect(v.handle.parse("  Yahia_99 ")).toBe("yahia_99")
        expect(v.handle.safeParse("ab").success).toBe(false)
        expect(v.handle.safeParse("legacy_yahia").success).toBe(false)
        expect(v.handle.safeParse("has space").success).toBe(false)
    })

    it("limits post and reply text by code points and trims", () => {
        expect(v.postContent.parse("  hello  ")).toBe("hello")
        expect(v.postContent.safeParse("🌿".repeat(280)).success).toBe(true)
        expect(v.postContent.safeParse("🌿".repeat(281)).success).toBe(false)
        expect(v.postContent.safeParse("   ").success).toBe(false)
        expect(v.commentContent.safeParse("x".repeat(221)).success).toBe(false)
        expect(v.displayName.safeParse("two\nlines").success).toBe(false)
        expect(v.bio.safeParse("two\nlines").success).toBe(true)
    })

    it("validates authenticator codes, tokens and instants", () => {
        expect(v.totpCode.safeParse("123456").success).toBe(true)
        expect(v.totpCode.safeParse("12345a").success).toBe(false)
        expect(v.token43.safeParse("a".repeat(43)).success).toBe(true)
        expect(v.token43.safeParse("a".repeat(44)).success).toBe(false)
        expect(v.instant.parse("2026-12-22T10:00:00.000Z")).toBeInstanceOf(Date)
        expect(v.instant.safeParse("yesterday").success).toBe(false)
    })

    it("bounds page sizes", () => {
        expect(v.pageQuery.parse({}).limit).toBe(20)
        expect(v.pageQuery.safeParse({ limit: "51" }).success).toBe(false)
        expect(v.pageQuery.safeParse({ unknown: "1" }).success).toBe(false)
    })
})
