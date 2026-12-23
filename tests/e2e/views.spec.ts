import { expect, test } from "@playwright/test"
import { expectAccessible, signIn } from "./helpers"

// Accessibility in the views the other tests don't open: dark on desktop, the
// icon rail on a tablet and the bottom navigation on a phone, for every page
// layout, staff tables included. A one-off sweep outside the suite once found
// two serious problems only these views show (an unnamed tablet brand link and
// a phone table region that could not take focus), and a screenshot review
// found the phone brand text hidden by a stray rule; its first run found a
// staff page wider than a phone (P-031). Problem log P-018, P-019, P-031.

const VIEWS = [
    { name: "dark desktop", width: 1360, height: 900, colorScheme: "dark", phone: false },
    { name: "light tablet", width: 1024, height: 768, colorScheme: "light", phone: false },
    { name: "dark phone", width: 390, height: 844, colorScheme: "dark", phone: true }
] as const

const PAGES = [
    "/", "/?feed=latest", "/users", "/search?type=posts&q=the", "/notifications", "/bookmarks", "/stats",
    "/account/settings", "/account/security", "/account/privacy", "/account/safety", "/analytics/me",
    "/admin/reports", "/admin/users?q=noura", "/admin/audit", "/admin/invites", "/admin/controls", "/admin/analytics"
]

test("every page layout is accessible in dark, tablet and phone views", async ({ page }) => {
    test.setTimeout(360_000)
    await signIn(page, "yahia")
    await page.goto("/?feed=latest")
    const post = await page.locator('main a[href^="/post/"]').first().getAttribute("href")
    const profile = await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Profile" }).first().getAttribute("href")
    expect(post).toMatch(/^\/post\/\d+$/)
    expect(profile).toMatch(/^\/profile\/\d+$/)
    for (const view of VIEWS) {
        await page.setViewportSize({ width: view.width, height: view.height })
        await page.emulateMedia({ colorScheme: view.colorScheme })
        for (const path of [...PAGES, post!, profile!]) {
            await page.goto(path)
            await page.waitForLoadState("networkidle")
            await expect(page.getByRole("main")).toBeVisible()
            await expectAccessible(page, `${view.name} ${path}`)
            // Nothing scrolls sideways; wide tables scroll inside their region.
            expect(await page.evaluate(() => document.documentElement.scrollWidth), `${view.name} ${path} width`).toBeLessThanOrEqual(view.width)
        }
        if (view.phone) await expect(page.locator(".mobile-bar .brand").getByText("Mingrove", { exact: true })).toBeVisible()
    }
})
