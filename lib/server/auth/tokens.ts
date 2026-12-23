import { randomToken, sha256 } from "../crypto"
import { dbNow, type Tx } from "../db/transaction"

// Purpose-bound account tokens (MINGROVE section 3, AccountToken). One
// outstanding token per member and purpose; reissue invalidates the older one
// in the same transaction. Only the SHA-256 digest is stored.

export type TokenPurpose = "VERIFY_EMAIL" | "RESET_PASSWORD" | "RECOVER_FACTOR"

const HOUR = 60 * 60 * 1000
export const TOKEN_TTL_MS: Record<TokenPurpose, number> = {
    VERIFY_EMAIL: 24 * HOUR,
    RESET_PASSWORD: 30 * 60 * 1000,
    RECOVER_FACTOR: 10 * 24 * HOUR
}
export const RECOVER_FACTOR_DELAY_MS = 72 * HOUR

export async function invalidateTokens(tx: Tx, userId: number, purposes: TokenPurpose[]): Promise<number> {
    const now = await dbNow(tx)
    const result = await tx.accountToken.updateMany({
        where: { userId, purpose: { in: purposes }, consumedAt: null, invalidatedAt: null },
        data: { invalidatedAt: now }
    })
    return result.count
}

export async function issueToken(tx: Tx, user: { id: number; authVersion: number }, purpose: TokenPurpose,
    options: { notBefore?: Date; expiresAt?: Date } = {}): Promise<{ raw: string; id: string; expiresAt: Date; notBefore: Date | null }> {
    const now = await dbNow(tx)
    await invalidateTokens(tx, user.id, [purpose])
    const raw = randomToken()
    const expiresAt = options.expiresAt ?? new Date(now.getTime() + TOKEN_TTL_MS[purpose])
    const notBefore = purpose === "RECOVER_FACTOR" ? options.notBefore ?? new Date(now.getTime() + RECOVER_FACTOR_DELAY_MS) : null
    const token = await tx.accountToken.create({
        data: { userId: user.id, purpose, tokenDigest: sha256(raw), authVersion: user.authVersion, notBefore, expiresAt, createdAt: now },
        select: { id: true }
    })
    return { raw, id: token.id, expiresAt, notBefore }
}

// Gives an outstanding token a fresh secret, keeping its dates. Used when the
// worker emails a RECOVER_FACTOR link created earlier by the request.
export async function rotateTokenSecret(tx: Tx, tokenId: string): Promise<string> {
    const raw = randomToken()
    await tx.accountToken.update({ where: { id: tokenId }, data: { tokenDigest: sha256(raw) } })
    return raw
}

export interface LockedToken {
    id: string
    userId: number
    purpose: TokenPurpose
    authVersion: number
    notBefore: Date | null
    expiresAt: Date
    consumedAt: Date | null
    invalidatedAt: Date | null
}

// Locks the token row. The caller locks the member row first (lock order),
// so it looks the token up without a lock, then locks member, then token.
export async function findToken(tx: Tx, raw: string, purpose: TokenPurpose): Promise<LockedToken | null> {
    const token = await tx.accountToken.findUnique({
        where: { tokenDigest: sha256(raw) },
        select: { id: true, userId: true, purpose: true, authVersion: true, notBefore: true, expiresAt: true, consumedAt: true, invalidatedAt: true }
    })
    if (!token || token.purpose !== purpose) return null
    return token as LockedToken
}

export async function lockToken(tx: Tx, tokenId: string): Promise<LockedToken | null> {
    const rows = await tx.$queryRaw<LockedToken[]>`
        SELECT id::text AS id, "userId", purpose::text AS purpose, "authVersion", "notBefore", "expiresAt", "consumedAt", "invalidatedAt"
        FROM "AccountToken" WHERE id = ${tokenId}::uuid FOR UPDATE`
    return rows[0] ?? null
}

export function tokenUsable(token: LockedToken, now: Date, authVersion: number): boolean {
    return !token.consumedAt && !token.invalidatedAt && token.expiresAt > now && token.authVersion === authVersion
}
