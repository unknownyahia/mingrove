import { expect, type Page, test } from "@playwright/test"
import { signIn, signInWithCode } from "./helpers"

// Both tests use hamad. Each starts from whatever state the previous attempt
// left (a retry may find the account deactivated) and reactivates first.

async function signInActive(page: Page) {
    await signIn(page, "hamad", /\/(account\/status)?$/)
    if (new URL(page.url()).pathname === "/account/status") await reactivate(page)
}

async function reactivate(page: Page) {
    await page.getByRole("button", { name: "Reactivate account" }).click()
    await page.waitForURL(/\/$/)
}

test("deactivating hides the account until the member reactivates", async ({ page }) => {
    await signInActive(page)
    await page.goto("/account/privacy")
    await page.getByRole("button", { name: "Deactivate", exact: true }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click()
    await page.waitForURL(/\/login\?deactivated=1/)
    await expect(page.getByText("Your account is deactivated.")).toBeVisible()
    await signInWithCode(page, "hamad", /\/account\/status/)
    await expect(page.getByText("Your account is deactivated", { exact: true })).toBeVisible()
    await reactivate(page)
    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible()
})

// Regression for a race seen in CI: a member request that was already in
// flight fails with 401 once the server has deactivated the account, and its
// session check resolves while leave() is still navigating. The session check
// must not replace leave's destination with /login?next=...
test("a request failing during deactivation doesn't change where the member lands", async ({ page }) => {
    await signInActive(page)
    // Hold the inbox count request the page makes on load, and send it on only
    // after the server has deactivated the account (it then answers 401).
    let releaseInbox: () => void = () => undefined
    const inboxGate = new Promise<void>(resolve => {
        releaseInbox = resolve
    })
    await page.route("**/api/notifications?filter=unread*", async route => {
        await inboxGate
        await route.continue()
    })
    await page.goto("/account/privacy")
    await expect(page.getByRole("button", { name: "Deactivate", exact: true })).toBeEnabled()
    // Slow the session check and page navigations so they overlap.
    await page.route("**/api/auth/me", async route => {
        await new Promise(resolve => setTimeout(resolve, 1500))
        await route.continue()
    })
    await page.route("**/_next/data/**", async route => {
        await new Promise(resolve => setTimeout(resolve, 3000))
        await route.continue()
    })
    await page.route("**/api/account/deactivate", async route => {
        const response = await route.fetch()
        const unauthorized = page.waitForResponse(r => r.url().includes("/api/notifications") && r.status() === 401)
        releaseInbox()
        await unauthorized
        await page.waitForTimeout(200)
        await route.fulfill({ response })
    })
    await page.getByRole("button", { name: "Deactivate", exact: true }).click()
    await page.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click()
    await page.waitForURL(/\/login\?/, { timeout: 15_000 })
    // Give a late session check time to navigate, then confirm nothing did.
    await page.waitForTimeout(4_500)
    expect(new URL(page.url()).search).toBe("?deactivated=1")
    await expect(page.getByText("Your account is deactivated.")).toBeVisible()
    await page.unrouteAll({ behavior: "ignoreErrors" })
})
