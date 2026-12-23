import { expect, test } from "@playwright/test"
import { DEV_PASSWORD } from "./env"
import { collectProblems, expectAccessible, nextTotpStep, rememberSecret, secretOf, signIn, signInAndEnroll, signInWithCode, totp } from "./helpers"

test.describe("authentication", () => {
    test("guests are sent to sign in, with security headers on every page", async ({ page }) => {
        const response = await page.goto("/")
        await expect(page).toHaveURL(/\/login\?next=%2F/)
        const headers = (await page.request.get("/login")).headers()
        expect(headers["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/)
        expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'")
        expect(headers["content-security-policy"]).not.toContain("unsafe-eval")
        expect(headers["content-security-policy"]).not.toContain("unsafe-inline")
        expect(headers["x-content-type-options"]).toBe("nosniff")
        expect(headers["referrer-policy"]).toBe("no-referrer")
        expect(headers["cache-control"]).toContain("no-store")
        expect(response?.status()).toBeLessThan(400)
        // Pages answer GET and HEAD only; the API answers its declared methods.
        for (const method of ["PUT", "OPTIONS", "DELETE"]) {
            expect((await page.request.fetch("/login", { method })).status(), `${method} /login`).toBe(405)
            expect((await page.request.fetch("/api/posts", { method })).status(), `${method} /api/posts`).toBe(405)
        }
        // TRACE never echoes the request. Next's runtime refuses it before the
        // proxy runs; Caddy answers 405 in hosted environments.
        const trace = await page.request.fetch("/login", { method: "TRACE", headers: { "X-Probe": "trace-echo" } })
        expect(trace.status()).toBeGreaterThanOrEqual(400)
        expect(await trace.text()).not.toContain("trace-echo")
        expect((await page.request.fetch("/api/posts", { method: "TRACE" })).status()).toBe(405)
        // No CORS grant for other origins.
        const cross = await page.request.get("/api/auth/me", { headers: { Origin: "https://evil.example" } })
        expect(cross.headers()["access-control-allow-origin"]).toBeUndefined()
    })

    test("a wrong password shows one generic message", async ({ page }) => {
        await page.goto("/login")
        await page.getByLabel("Email").fill("khalid@mingrove.test")
        await page.getByLabel("Password", { exact: true }).fill("not the right password at all")
        await page.getByRole("button", { name: "Sign in" }).click()
        await expect(page.getByRole("main").getByRole("alert")).toBeVisible()
        await expect(page).toHaveURL(/\/login/)
        await expect(page.getByLabel("Password", { exact: true })).toHaveValue("")
    })

    test("first sign-in enrolls an authenticator; later sign-ins need a code", async ({ page }) => {
        const problems = collectProblems(page)
        await signInAndEnroll(page, "abdulaziz")
        await expect(page.getByRole("heading", { name: "Home" })).toBeVisible()
        // Nothing sensitive in browser storage: the CSRF value lives in memory (ASVS 14.3.3).
        const stored = await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }))
        expect(stored.local.filter(key => key !== "mingrove-theme")).toEqual([])
        expect(stored.session).toEqual([])
        await page.getByRole("button", { name: "Sign out" }).first().click()
        await page.waitForURL(/\/login/)
        await signInWithCode(page, "abdulaziz")
        await expect(page.getByRole("heading", { name: "Home" })).toBeVisible()
        expect(problems).toEqual([])
    })

    test("a code can't be reused within its time step", async ({ page }) => {
        // signIn (not signInAndEnroll) so a retried test reuses the enrollment.
        await signIn(page, "aisha")
        const secret = secretOf("aisha")
        await page.getByRole("button", { name: "Sign out" }).first().click()
        await nextTotpStep(page)
        const code = totp(secret)
        for (let attempt = 0; attempt < 2; attempt++) {
            await page.goto("/login")
            await page.getByLabel("Email").fill("aisha@mingrove.test")
            await page.getByLabel("Password", { exact: true }).fill(DEV_PASSWORD)
            await page.getByRole("button", { name: "Sign in" }).click()
            await page.waitForURL(/\/auth\/challenge/)
            await page.getByLabel("Authenticator code").fill(code)
            await page.getByRole("button", { name: "Verify" }).click()
            if (attempt === 0) {
                await page.waitForURL(/\/$/)
                await page.getByRole("button", { name: "Sign out" }).first().click()
            } else {
                await expect(page.getByRole("main").getByRole("alert")).toBeVisible()
                await expect(page).toHaveURL(/\/auth\/challenge/)
            }
        }
    })

    test("signing in follows the server when an earlier attempt left enrollment unfinished", async ({ page }) => {
        // P-033: an attempt that stops after the secret is shown, before the code is
        // confirmed, as a failed test does; the next attempt must enroll, not wait
        // for a code page. (On a retry the member may already be enrolled.)
        await page.goto("/login")
        await page.getByLabel("Email").fill("yousef@mingrove.test")
        await page.getByLabel("Password", { exact: true }).fill(DEV_PASSWORD)
        await page.getByRole("button", { name: "Sign in" }).click()
        await page.waitForURL(/\/auth\/(mfa|challenge)/)
        if (page.url().includes("/auth/mfa")) rememberSecret("yousef", await page.locator("code.secret").innerText())
        await signIn(page, "yousef")
        await expect(page.getByRole("heading", { name: "Home" })).toBeVisible()
    })

    test("registration explains the password rules and checks the confirmation", async ({ page }) => {
        await page.goto("/register")
        await expectAccessible(page, "register")
        await page.getByLabel("Password", { exact: true }).fill("a long enough passphrase")
        await page.getByLabel("Confirm password").fill("something else entirely")
        await expect(page.getByText("The passwords don't match.")).toBeVisible()
    })

    test("anonymous pages are accessible", async ({ page }) => {
        for (const path of ["/login", "/forgot-password", "/verify-email", "/reset-password"]) {
            await page.goto(path)
            await expectAccessible(page, path)
        }
    })
})
