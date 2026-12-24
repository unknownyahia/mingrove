import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import AxeBuilder from "@axe-core/playwright"
import { expect, type Page } from "@playwright/test"
import { generateSync } from "otplib"
import { DEV_PASSWORD, SCRATCH } from "./env"

// Shared steps. Each test signs in as its own seeded member so authenticator
// codes, which are accepted once per 30-second step (D-21), never collide.
// Enrolled secrets are kept in the run's scratch folder so a retried test in a
// new worker can still sign in.

const SECRETS_FILE = path.join(SCRATCH, "e2e-secrets.json")

function loadSecrets(): Record<string, string> {
    return existsSync(SECRETS_FILE) ? JSON.parse(readFileSync(SECRETS_FILE, "utf8")) : {}
}

// Recorded when the secret is shown, before the code is confirmed, so a retry
// can still sign in if the confirmation reached the server but the test failed.
export function rememberSecret(username: string, secret: string) {
    mkdirSync(SCRATCH, { recursive: true })
    writeFileSync(SECRETS_FILE, JSON.stringify({ ...loadSecrets(), [username]: secret }))
}

export function secretOf(username: string): string {
    const secret = loadSecrets()[username]
    if (!secret) throw new Error(`No authenticator secret recorded for ${username}`)
    return secret
}

export function totp(secret: string): string {
    return generateSync({ secret })
}

export async function nextTotpStep(page: Page) {
    await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 300)
}

// A code is accepted only in its own 30-second step (D-21). Typed in the last
// moments of a step it can reach the server in the next one and be refused, so
// start a fresh step when fewer than five seconds remain (P-033).
async function freshTotpWindow(page: Page) {
    const remaining = 30_000 - (Date.now() % 30_000)
    if (remaining < 5_000) await page.waitForTimeout(remaining + 300)
}

async function submitPassword(page: Page, username: string) {
    await page.goto("/login")
    await page.getByLabel("Email").fill(`${username}@mingrove.test`)
    await page.getByLabel("Password", { exact: true }).fill(DEV_PASSWORD)
    await page.getByRole("button", { name: "Sign in" }).click()
}

async function enrollShownSecret(page: Page, username: string) {
    const secret = await page.locator("code.secret").innerText()
    rememberSecret(username, secret)
    await freshTotpWindow(page)
    await page.getByLabel("Six-digit code").fill(totp(secret))
    await page.getByRole("button", { name: "Confirm" }).click()
    await expect(page.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible()
    await expect(page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem")).toHaveCount(8)
    await page.getByLabel("I've saved my recovery codes").check()
    await page.getByRole("button", { name: "Continue" }).click()
    await page.waitForURL(/\/$/)
    return secret
}

async function answerChallenge(page: Page, username: string, landing: RegExp) {
    await nextTotpStep(page)
    await page.getByLabel("Authenticator code").fill(totp(secretOf(username)))
    await page.getByRole("button", { name: "Verify" }).click()
    await page.waitForURL(landing)
}

export async function signInAndEnroll(page: Page, username: string) {
    await submitPassword(page, username)
    await page.waitForURL(/\/auth\/mfa/)
    return enrollShownSecret(page, username)
}

export async function signInWithCode(page: Page, username: string, landing: RegExp = /\/$/) {
    await submitPassword(page, username)
    await page.waitForURL(/\/auth\/challenge/)
    await answerChallenge(page, username, landing)
}

export function collectProblems(page: Page) {
    const problems: string[] = []
    page.on("console", message => {
        if (message.type() === "error") problems.push(`console: ${message.text()}`)
    })
    page.on("pageerror", error => problems.push(`page error: ${error.message}`))
    page.on("response", response => {
        if (response.status() >= 400) problems.push(`response: ${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`)
    })
    return problems
}

// An id in a URL: posts and profiles use numbers, reports use UUIDs. Tests
// match ids with this, never with \d+ alone (P-042).
export const URL_ID = "(?:\\d+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})"

export async function expectAccessible(page: Page, label: string) {
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()
    const serious = results.violations.filter(violation => violation.impact === "serious" || violation.impact === "critical")
    expect(serious.map(violation => `${violation.id}: ${violation.nodes.map(node => node.target.join(" ")).join(", ")}`), label).toEqual([])
}

// Signs in from whatever state the account is in, as the server reports it:
// enrollment when the server asks for it, otherwise a code. It used to choose
// by the secrets recorded here, which a failed enrollment leaves behind, so a
// retry waited for a code page that never came (P-033).
export async function signIn(page: Page, username: string, landing?: RegExp) {
    await submitPassword(page, username)
    await page.waitForURL(/\/auth\/(mfa|challenge)/)
    if (new URL(page.url()).pathname.startsWith("/auth/mfa")) await enrollShownSecret(page, username)
    else await answerChallenge(page, username, landing ?? /\/$/)
}
