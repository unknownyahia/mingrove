import { expect, test } from "@playwright/test"
import { expectAccessible, signIn } from "./helpers"

test("the mobile layout uses the bottom navigation", async ({ page }) => {
    await signIn(page, "yousef")
    const bottom = page.getByRole("navigation", { name: "Main" }).filter({ has: page.getByRole("link", { name: "Post" }) })
    await expect(bottom).toBeVisible()
    await bottom.getByRole("link", { name: "Discover" }).click()
    await page.waitForURL(/\/users/)
    await expect(page.getByRole("heading", { name: "Discover people" })).toBeVisible()
    await expectAccessible(page, "mobile discover")
    const width = await page.evaluate(() => document.documentElement.scrollWidth)
    expect(width).toBeLessThanOrEqual(page.viewportSize()!.width)
    // Sign-out stays visible on small screens (ASVS 7.4.4).
    const signOut = page.getByRole("banner").getByRole("button", { name: "Sign out" })
    await expect(signOut).toBeVisible()
    await signOut.click()
    await page.waitForURL(/\/login/)
})
