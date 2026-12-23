import os from "node:os"
import path from "node:path"

// Configuration for the end-to-end server (Playwright starts `next start`
// with it). Keys are fixed test-only values, as in tests/setup/env.ts.

export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100)
export const E2E_BASE = `http://localhost:${E2E_PORT}`
export const E2E_DB = process.env.E2E_DATABASE ?? "mingrove_e2e"
export const DEV_PASSWORD = "mingrove grove walk at dawn"

const testKey = (label: string) => Buffer.from(label.padEnd(32, "#").slice(0, 32)).toString("base64url")
const scratch = path.join(os.tmpdir(), "mingrove-e2e")

export function databaseUrl(database = E2E_DB): string {
    const admin = process.env.TEST_DATABASE_ADMIN_URL
    if (!admin) throw new Error("Set TEST_DATABASE_ADMIN_URL to a PostgreSQL URL whose role can create databases")
    const url = new URL(admin)
    url.pathname = `/${database}`
    return url.toString()
}

export function e2eEnv(): Record<string, string> {
    const limits = ["AUTH_REGISTER_IP", "AUTH_EMAIL_IP", "AUTH_PASSWORD_IP", "AUTH_TOKEN_IP", "POST_CREATE_MEMBER", "COMMENT_CREATE_MEMBER",
        "SOCIAL_TOGGLE_MEMBER", "UPLOAD_MEMBER", "REPORT_MEMBER", "SEARCH_MEMBER", "READ_MEMBER", "EXPORT_MEMBER", "ADMIN_SEARCH_MEMBER", "ADMIN_INVITE_MEMBER"]
    return {
        APP_ENV: "test",
        APP_URL: E2E_BASE,
        DATABASE_URL: databaseUrl(),
        CSRF_HMAC_KEY: testKey("csrf-e2e-key"),
        CURSOR_HMAC_KEY: testKey("cursor-e2e-key"),
        RATE_HMAC_KEY: testKey("rate-e2e-key"),
        INVITE_HMAC_KEY: testKey("invite-e2e-key"),
        AUDIT_HMAC_KEY: testKey("audit-e2e-key"),
        MFA_KEYRING: `e2e-1:${testKey("mfa-e2e-key-1")}`,
        MFA_ACTIVE_KEY_ID: "e2e-1",
        STORAGE_DRIVER: "fs",
        STORAGE_FS_ROOT: path.join(scratch, "storage"),
        JOURNAL_STORAGE_DRIVER: "fs",
        JOURNAL_FS_ROOT: path.join(scratch, "journal"),
        MAIL_DRIVER: "memory",
        LOG_LEVEL: "warn",
        STATS_REFRESH_SECONDS: "0",
        PASSWORD_SCREEN_FILE: "data/breached-passwords.txt.gz",
        MAX_ACCOUNTS: "100000",
        ...Object.fromEntries(limits.map(limit => [`RATE_LIMIT_${limit}`, "100000"]))
    }
}

export const SCRATCH = scratch
