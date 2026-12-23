// Deterministic test configuration. Keys are fixed test-only values; nothing
// here is used outside the test runner.
const testKey = (label: string) => Buffer.from(label.padEnd(32, "#").slice(0, 32)).toString("base64url")

import os from "node:os"
import path from "node:path"

const scratch = path.join(os.tmpdir(), "mingrove-tests", String(process.pid))

const defaults: Record<string, string> = {
    APP_ENV: "test",
    APP_URL: "http://localhost:3000",
    CSRF_HMAC_KEY: testKey("csrf-test-key"),
    CURSOR_HMAC_KEY: testKey("cursor-test-key"),
    RATE_HMAC_KEY: testKey("rate-test-key"),
    INVITE_HMAC_KEY: testKey("invite-test-key"),
    AUDIT_HMAC_KEY: testKey("audit-test-key"),
    MFA_KEYRING: `test-1:${testKey("mfa-test-key-1")},test-0:${testKey("mfa-test-key-0")}`,
    MFA_ACTIVE_KEY_ID: "test-1",
    STORAGE_DRIVER: "fs",
    STORAGE_FS_ROOT: path.join(scratch, "storage"),
    JOURNAL_STORAGE_DRIVER: "fs",
    JOURNAL_FS_ROOT: path.join(scratch, "journal"),
    MAIL_DRIVER: "memory",
    LOG_LEVEL: "silent",
    STATS_REFRESH_SECONDS: "0",
    PASSWORD_SCREEN_FILE: "tests/fixtures/breached-passwords.txt.gz",
    DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://unused/unit",
    // Every test request comes from 127.0.0.1: per-IP limits are raised here and
    // exercised by dedicated tests that set their own limit.
    RATE_LIMIT_AUTH_REGISTER_IP: "100000",
    RATE_LIMIT_AUTH_EMAIL_IP: "100000",
    RATE_LIMIT_AUTH_PASSWORD_IP: "100000",
    RATE_LIMIT_AUTH_TOKEN_IP: "100000",
    RATE_LIMIT_POST_CREATE_MEMBER: "100000",
    RATE_LIMIT_COMMENT_CREATE_MEMBER: "100000",
    RATE_LIMIT_SOCIAL_TOGGLE_MEMBER: "100000",
    RATE_LIMIT_UPLOAD_MEMBER: "100000",
    RATE_LIMIT_REPORT_MEMBER: "100000",
    RATE_LIMIT_SEARCH_MEMBER: "100000",
    RATE_LIMIT_READ_MEMBER: "100000",
    RATE_LIMIT_EXPORT_MEMBER: "100000",
    RATE_LIMIT_ADMIN_SEARCH_MEMBER: "100000",
    RATE_LIMIT_ADMIN_INVITE_MEMBER: "100000",
    MAX_ACCOUNTS: "100000",
    QUOTA_EMAIL_DAILY: "100000",
    QUOTA_EMAIL_MONTHLY: "100000",
    ARGON2_MEMORY_KIB: "19456"
}

for (const [key, value] of Object.entries(defaults)) {
    if (process.env[key] === undefined) process.env[key] = value
}
