import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"

// Buffers over a plain ArrayBuffer: the type Prisma uses for Bytes columns.
export type Bytes = Buffer<ArrayBuffer>

// Opaque credentials: 32 random bytes, base64url. Only their SHA-256 digest is stored.
export function randomToken(bytes = 32): string {
    return randomBytes(bytes).toString("base64url")
}

export function sha256(data: string | Buffer): Bytes {
    return createHash("sha256").update(data).digest()
}

export function sha256Hex(data: string | Buffer): string {
    return createHash("sha256").update(data).digest("hex")
}

export function hmac(key: Buffer, data: string | Buffer): Bytes {
    return createHmac("sha256", key).update(data).digest()
}

export function safeEqual(a: Buffer | string, b: Buffer | string): boolean {
    const x = Buffer.isBuffer(a) ? a : Buffer.from(a)
    const y = Buffer.isBuffer(b) ? b : Buffer.from(b)
    if (x.length !== y.length) return false
    return timingSafeEqual(x, y)
}

export interface Sealed {
    ciphertext: Bytes
    nonce: Bytes
    tag: Bytes
}

// AES-256-GCM with a random 12-byte nonce, a 16-byte tag and associated data
// binding the value to its record and purpose (MINGROVE section 4).
export function seal(key: Buffer, plaintext: Buffer, aad: string): Sealed {
    const nonce: Bytes = randomBytes(12)
    const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 })
    cipher.setAAD(Buffer.from(aad, "utf8"))
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
    return { ciphertext, nonce, tag: cipher.getAuthTag() }
}

export function open(key: Buffer, sealed: { ciphertext: Uint8Array; nonce: Uint8Array; tag: Uint8Array }, aad: string): Bytes {
    const decipher = createDecipheriv("aes-256-gcm", key, sealed.nonce, { authTagLength: 16 })
    decipher.setAAD(Buffer.from(aad, "utf8"))
    decipher.setAuthTag(sealed.tag)
    return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()])
}
