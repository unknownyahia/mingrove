import { randomBytes, randomUUID } from "node:crypto"
import { generateSecret, generateURI, verify } from "otplib"
import { getConfig } from "../config"
import { type Bytes, open, seal, sha256 } from "../crypto"
import { AppError } from "../errors"

// TOTP enrollment and verification (MINGROVE section 4; D-21). Secrets are
// encrypted with AES-256-GCM under a versioned keyring, bound by associated
// data to the enrollment, the member and the purpose.

export const TOTP_ISSUER = "Mingrove"
export const ENROLLMENT_TTL_MS = 10 * 60 * 1000
export const RECOVERY_CODE_COUNT = 8

function aad(enrollmentId: string, identityKey: string) {
    return `mingrove:mfa-secret:v1:${enrollmentId}:${identityKey}`
}

export interface SealedSecret {
    id: string
    encryptedSecret: Bytes
    nonce: Bytes
    authenticationTag: Bytes
    keyVersion: string
}

export function newEnrollmentSecret(identityKey: string): { secret: string; sealed: SealedSecret } {
    const config = getConfig()
    const secret = generateSecret({ length: 20 })
    const id = randomUUID()
    const key = config.mfaKeyring.get(config.MFA_ACTIVE_KEY_ID)!
    const box = seal(key, Buffer.from(secret, "utf8"), aad(id, identityKey))
    return {
        secret,
        sealed: { id, encryptedSecret: box.ciphertext, nonce: box.nonce, authenticationTag: box.tag, keyVersion: config.MFA_ACTIVE_KEY_ID }
    }
}

export function openEnrollmentSecret(enrollment: {
    id: string
    encryptedSecret: Uint8Array
    nonce: Uint8Array
    authenticationTag: Uint8Array
    keyVersion: string
}, identityKey: string): string {
    const key = getConfig().mfaKeyring.get(enrollment.keyVersion)
    // Key failure denies the operation (fail closed).
    if (!key) throw new AppError("SERVICE_UNAVAILABLE", { message: "MFA key unavailable" })
    try {
        return open(key, { ciphertext: enrollment.encryptedSecret, nonce: enrollment.nonce, tag: enrollment.authenticationTag }, aad(enrollment.id, identityKey)).toString("utf8")
    } catch (error) {
        throw new AppError("SERVICE_UNAVAILABLE", { message: "MFA secret could not be opened", cause: error })
    }
}

export function provisioningUri(secret: string, accountLabel: string): string {
    return generateURI({ issuer: TOTP_ISSUER, label: accountLabel, secret })
}

// Current time step only (epochTolerance [0, 0]); the step must be later than
// the last accepted one. Returns the accepted step, or null.
export async function verifyTotp(secret: string, code: string, lastAcceptedStep: bigint | number | null, epochSeconds: number): Promise<number | null> {
    const result = await verify({
        secret,
        token: code,
        epoch: epochSeconds,
        epochTolerance: [0, 0],
        ...(lastAcceptedStep !== null && lastAcceptedStep !== undefined ? { afterTimeStep: Number(lastAcceptedStep) } : {})
    }).catch(() => ({ valid: false as const }))
    if (!result.valid) return null
    const step = (result as { timeStep?: number }).timeStep
    return typeof step === "number" ? step : Math.floor(epochSeconds / 30)
}

const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

// Eight independent codes of 24 characters from a 32-symbol alphabet: 120
// bits each, above the 112 bits ASVS 5.0 (6.5.2) requires before a lookup
// secret may be stored as a plain SHA-256 digest.
export const RECOVERY_CODE_LENGTH = 24

export function newRecoveryCodes(): { codes: string[]; digests: Bytes[] } {
    const codes: string[] = []
    for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
        const bytes = randomBytes(RECOVERY_CODE_LENGTH)
        const chars = Array.from(bytes, byte => RECOVERY_ALPHABET[byte % 32]).join("")
        codes.push(chars.match(/.{4}/g)!.join("-"))
    }
    return { codes, digests: codes.map(recoveryCodeDigest) }
}

export function normalizeRecoveryCode(code: string): string {
    return code.toUpperCase().replace(/[^A-Z0-9]/g, "")
}

export function recoveryCodeDigest(code: string): Bytes {
    return sha256(`mingrove:recovery:${normalizeRecoveryCode(code)}`)
}
