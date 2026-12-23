import { z } from "zod"

// Validated runtime configuration (MINGROVE section 9, "Environment variables
// and validation"). Read once, lazily, so tests can set the environment first.

const FEATURE_KEYS = ["REGISTRATION", "INVITES", "UPLOADS", "EXPORTS", "SEARCH", "NOTIFICATIONS_STREAM", "ANALYTICS"] as const
export type FeatureKey = (typeof FEATURE_KEYS)[number]
export const ALL_FEATURE_KEYS: readonly FeatureKey[] = FEATURE_KEYS

const bool = z.enum(["true", "false", "1", "0", "yes", "no"]).transform(v => ["true", "1", "yes"].includes(v))
const key32 = z.string().min(1).transform((value, ctx) => {
    const bytes = Buffer.from(value, "base64url")
    if (bytes.length < 32) {
        ctx.addIssue({ code: "custom", message: "must be at least 32 bytes, base64url encoded" })
        return z.NEVER
    }
    return bytes
})

const schema = z.object({
    APP_ENV: z.enum(["development", "test", "demo", "production"]).default("development"),
    APP_URL: z.url(),
    DATABASE_URL: z.string().min(1),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
    TRUSTED_PROXY_CIDRS: z.string().default(""),
    CSRF_HMAC_KEY: key32,
    CURSOR_HMAC_KEY: key32,
    RATE_HMAC_KEY: key32,
    INVITE_HMAC_KEY: key32,
    AUDIT_HMAC_KEY: key32,
    MFA_KEYRING: z.string().min(1),
    MFA_ACTIVE_KEY_ID: z.string().min(1).max(40),
    STORAGE_DRIVER: z.enum(["s3", "fs"]).default("s3"),
    STORAGE_FS_ROOT: z.string().default(".data/storage"),
    S3_ENDPOINT: z.string().optional(),
    S3_REGION: z.string().default("us-east-1"),
    S3_BUCKET: z.string().default("mingrove-media"),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_FORCE_PATH_STYLE: bool.default(true),
    JOURNAL_STORAGE_DRIVER: z.enum(["s3", "fs"]).optional(),
    JOURNAL_FS_ROOT: z.string().default(".data/journal"),
    JOURNAL_S3_BUCKET: z.string().default("mingrove-privacy-journal"),
    JOURNAL_S3_ACCESS_KEY_ID: z.string().optional(),
    JOURNAL_S3_SECRET_ACCESS_KEY: z.string().optional(),
    // Each journal segment is written with object-lock retention (D-10). Only
    // a local bucket without object lock (SeaweedFS in compose.yaml) turns it off.
    JOURNAL_OBJECT_LOCK: bool.default(true),
    STATS_REFRESH_SECONDS: z.coerce.number().int().min(0).default(60),
    MAIL_DRIVER: z.enum(["smtp", "log", "memory"]).default("smtp"),
    MAIL_HOST: z.string().default("localhost"),
    MAIL_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
    MAIL_TLS: bool.default(false),
    MAIL_USER: z.string().optional(),
    MAIL_PASSWORD: z.string().optional(),
    MAIL_FROM: z.string().default("Mingrove <no-reply@mingrove.local>"),
    DEMO_INVITES_REQUIRED: bool.default(false),
    DEMO_DATASET_LABEL: z.string().max(80).optional(),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),
    PASSWORD_SCREEN_FILE: z.string().default("data/breached-passwords.txt.gz"),
    ARGON2_MEMORY_KIB: z.coerce.number().int().min(19456).default(19456),
    ARGON2_TIME_COST: z.coerce.number().int().min(2).default(2),
    MAX_ACCOUNTS: z.coerce.number().int().min(0).default(100),
    WEEKLY_INVITES: z.coerce.number().int().min(0).default(20),
    // Hosted-demo quotas (PLAN section 12; D-28).
    QUOTA_EMAIL_DAILY: z.coerce.number().int().min(0).default(100),
    QUOTA_EMAIL_MONTHLY: z.coerce.number().int().min(0).default(1000),
    QUOTA_MEMBER_MEDIA_BYTES: z.coerce.number().int().min(0).default(50 * 1024 * 1024),
    QUOTA_MEMBER_MEDIA_COUNT: z.coerce.number().int().min(0).default(100),
    QUOTA_STORAGE_BYTES: z.coerce.number().int().min(0).default(2 * 1024 * 1024 * 1024),
    EXPORT_MAX_BYTES: z.coerce.number().int().min(1).default(100 * 1024 * 1024)
})

export type Config = Omit<z.infer<typeof schema>, "MFA_KEYRING" | "TRUSTED_PROXY_CIDRS"> & {
    appOrigin: string
    isHosted: boolean
    secureCookies: boolean
    mfaKeyring: Map<string, Buffer>
    trustedProxyCidrs: string[]
    emergencyPauses: Set<FeatureKey>
}

let cached: Config | null = null

// An empty value counts as unset, as the blank lines of .env.example are:
// optional settings take their defaults (JOURNAL_S3_ACCESS_KEY_ID= falls back
// to S3_ACCESS_KEY_ID) and an empty required key is reported as missing.
function setVariables(): Record<string, string> {
    const set: Record<string, string> = {}
    for (const [name, value] of Object.entries(process.env)) if (value !== undefined && value !== "") set[name] = value
    return set
}

export function getConfig(): Config {
    if (cached) return cached
    const parsed = schema.safeParse(setVariables())
    if (!parsed.success) {
        const problems = parsed.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`)
        throw new Error(`Invalid configuration:\n  ${problems.join("\n  ")}`)
    }
    const env = parsed.data
    const appOrigin = new URL(env.APP_URL).origin
    const isHosted = env.APP_ENV === "demo" || env.APP_ENV === "production"
    const trustedProxyCidrs = env.TRUSTED_PROXY_CIDRS.split(",").map(s => s.trim()).filter(Boolean)
    if (isHosted && trustedProxyCidrs.length === 0) {
        throw new Error("Invalid configuration: TRUSTED_PROXY_CIDRS is required in hosted environments (D-07)")
    }
    if (isHosted && !appOrigin.startsWith("https://")) {
        throw new Error("Invalid configuration: APP_URL must use HTTPS in hosted environments")
    }
    if (isHosted && (env.JOURNAL_STORAGE_DRIVER ?? env.STORAGE_DRIVER) === "s3" && !env.JOURNAL_OBJECT_LOCK) {
        throw new Error("Invalid configuration: JOURNAL_OBJECT_LOCK must stay on for an S3 journal in hosted environments (D-10)")
    }
    const mfaKeyring = parseKeyring(env.MFA_KEYRING)
    if (!mfaKeyring.has(env.MFA_ACTIVE_KEY_ID)) {
        throw new Error("Invalid configuration: MFA_ACTIVE_KEY_ID is not in MFA_KEYRING")
    }
    const emergencyPauses = new Set<FeatureKey>()
    for (const key of FEATURE_KEYS) {
        const value = process.env[`EMERGENCY_PAUSE_${key}`]
        if (value && ["true", "1", "yes"].includes(value.toLowerCase())) emergencyPauses.add(key)
    }
    const { MFA_KEYRING: _keyring, TRUSTED_PROXY_CIDRS: _cidrs, ...rest } = env
    cached = {
        ...rest,
        appOrigin,
        isHosted,
        // Plain cookie names and non-Secure cookies only for a localhost HTTP origin outside hosted environments.
        secureCookies: !(/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(appOrigin) && !isHosted),
        mfaKeyring,
        trustedProxyCidrs,
        emergencyPauses
    }
    return cached
}

// MFA_KEYRING: "keyId:base64urlKey,otherId:base64urlKey" with 32-byte AES-256 keys.
function parseKeyring(value: string): Map<string, Buffer> {
    const ring = new Map<string, Buffer>()
    for (const entry of value.split(",").map(s => s.trim()).filter(Boolean)) {
        const index = entry.indexOf(":")
        if (index <= 0) throw new Error("Invalid configuration: MFA_KEYRING entries are keyId:key")
        const id = entry.slice(0, index)
        const key = Buffer.from(entry.slice(index + 1), "base64url")
        if (key.length !== 32) throw new Error(`Invalid configuration: MFA key ${id} must be 32 bytes`)
        ring.set(id, key)
    }
    return ring
}

// Test hook: forget the cached configuration after changing the environment.
export function resetConfigForTests() {
    cached = null
}
