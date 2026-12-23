import { generateSync } from "otplib"
import { describe, expect, it } from "vitest"
import { newEnrollmentSecret, newRecoveryCodes, normalizeRecoveryCode, openEnrollmentSecret, provisioningUri, recoveryCodeDigest, verifyTotp } from "@/lib/server/auth/mfa"
import { screenPassword } from "@/lib/server/auth/password"

const identityKey = "22222222-2222-4222-8222-222222222222"

describe("authenticator secrets (D-21)", () => {
    it("seals each secret to its enrollment and member", () => {
        const { secret, sealed } = newEnrollmentSecret(identityKey)
        const row = { id: sealed.id, encryptedSecret: sealed.encryptedSecret, nonce: sealed.nonce, authenticationTag: sealed.authenticationTag, keyVersion: sealed.keyVersion }
        expect(openEnrollmentSecret(row, identityKey)).toBe(secret)
        expect(() => openEnrollmentSecret(row, "33333333-3333-4333-8333-333333333333")).toThrow()
        expect(() => openEnrollmentSecret({ ...row, id: "44444444-4444-4444-8444-444444444444" }, identityKey)).toThrow()
        expect(provisioningUri(secret, "yahia")).toMatch(/^otpauth:\/\/totp\/Mingrove:yahia\?/)
    })

    it("accepts only the current step, once", async () => {
        const { secret } = newEnrollmentSecret(identityKey)
        const now = 1_800_000_000
        const code = generateSync({ secret, epoch: now })
        const step = await verifyTotp(secret, code, null, now)
        expect(step).toBe(Math.floor(now / 30))
        expect(await verifyTotp(secret, code, step, now)).toBeNull()
        const previous = generateSync({ secret, epoch: now - 30 })
        expect(await verifyTotp(secret, previous, null, now)).toBeNull()
        expect(await verifyTotp(secret, "000000", null, now)).toBeNull()
    })

    it("issues eight distinct recovery codes stored as digests", () => {
        const { codes, digests } = newRecoveryCodes()
        expect(codes).toHaveLength(8)
        expect(new Set(codes).size).toBe(8)
        // 24 symbols of 5 bits: 120 bits, enough for an unsalted digest (ASVS 6.5.2).
        for (const code of codes) expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){5}$/)
        expect(recoveryCodeDigest(codes[0].toLowerCase().replaceAll("-", " ")).equals(digests[0])).toBe(true)
        expect(normalizeRecoveryCode("ab-cd ef")).toBe("ABCDEF")
    })
})

describe("password screening (D-08)", () => {
    const info = { username: "yahia", displayName: "Yahia Z", email: "palm4417@example.test" }

    it("requires 15 to 128 characters", () => {
        expect(screenPassword("short phrase", info)).toMatch(/15/)
        expect(screenPassword("x".repeat(129), info)).toMatch(/128/)
    })

    it("refuses personal information and the product name", () => {
        expect(screenPassword("my handle is yahia forever", info)).toMatch(/name/)
        expect(screenPassword("palm4417 rocks the house", info)).toMatch(/name/)
        expect(screenPassword("i really love mingrove a lot", info)).toMatch(/name/)
    })

    it("refuses passwords from the breached list, case-insensitively", () => {
        expect(screenPassword("CorrectHorseBatteryStaple", info)).toMatch(/breaches/)
        expect(screenPassword("a quiet walk by the water at noon", info)).toBeNull()
    })
})
