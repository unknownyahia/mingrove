import { expect, test } from "@playwright/test"
import { collectProblems, expectAccessible, signIn, URL_ID } from "./helpers"

test.describe("social features", () => {
    // One member per test: a first sign-in enrolls and needs no code.
    const MEMBER_FOR: Record<string, string> = {
        "post, like, reply and delete": "saleh",
        "character limits are counted in code points": "maryam",
        "member pages are accessible and keyboard reachable": "omar_k",
        "follow, mute and block from a profile": "layla",
        "live notifications reach the browser without buffering": "fatima_z"
    }
    test.beforeEach(async ({ page }, testInfo) => {
        await signIn(page, MEMBER_FOR[testInfo.title])
    })

    test("post, like, reply and delete", async ({ page }) => {
        const problems = collectProblems(page)
        const text = `End-to-end post ${Date.now()}`
        await page.getByLabel("Share something").fill(text)
        await page.getByRole("button", { name: "Post", exact: true }).click()
        const post = page.getByRole("article").filter({ hasText: text })
        await expect(post).toBeVisible()
        await post.getByRole("button", { name: /^Like\./ }).click()
        await expect(post.getByRole("button", { name: /^Unlike\. 1 likes/ })).toBeVisible()
        await post.getByRole("link", { name: /Replies/ }).click()
        await page.getByLabel("Reply").fill("A reply from the end-to-end test")
        await page.getByRole("button", { name: "Reply", exact: true }).click()
        await expect(page.getByText("A reply from the end-to-end test")).toBeVisible()
        await expectAccessible(page, "post detail")
        await page.getByRole("article").first().getByRole("button", { name: "More actions" }).click()
        await page.getByRole("menuitem", { name: "Delete" }).click()
        await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click()
        await page.waitForURL(/\/$/)
        await expect(page.getByText(text)).toHaveCount(0)
        expect(problems).toEqual([])
    })

    test("character limits are counted in code points", async ({ page }) => {
        await page.getByLabel("Share something").fill("🌿".repeat(281))
        await expect(page.getByText("281/280")).toBeVisible()
        await expect(page.getByRole("button", { name: "Post", exact: true })).toBeDisabled()
    })

    test("member pages are accessible and keyboard reachable", async ({ page }) => {
        for (const path of ["/", "/users", "/stats", "/notifications", "/bookmarks", "/search?type=posts&q=morning", "/account/settings", "/account/security", "/account/privacy", "/account/safety", "/analytics/me"]) {
            await page.goto(path)
            await page.waitForLoadState("networkidle")
            await expectAccessible(page, path)
        }
        await page.goto("/")
        await page.keyboard.press("Tab")
        await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused()
    })

    test("follow, mute and block from a profile", async ({ page }) => {
        // The profile's data arrives late, as on a busy machine: a click on a
        // result must still get there even if the search's delayed address
        // update fires on the way (P-034).
        await page.route("**/_next/data/**/profile/**", async route => {
            await new Promise(resolve => setTimeout(resolve, 800))
            await route.continue()
        })
        await page.goto("/users?q=fatima")
        await page.getByRole("main").getByRole("link", { name: /Fatima Z\./ }).first().click()
        await page.waitForURL(new RegExp(`/profile/${URL_ID}`))
        await page.unrouteAll({ behavior: "wait" })
        const main = page.getByRole("main")
        const follow = main.getByRole("button", { name: /^Follow(ing)? Fatima Z\./ })
        const pressed = await follow.getAttribute("aria-pressed")
        await follow.click()
        await expect(follow).toHaveAttribute("aria-pressed", pressed === "true" ? "false" : "true")
        await expectAccessible(page, "profile")
        await main.getByRole("button", { name: "More actions for @fatima_z" }).click()
        await page.getByRole("menuitem", { name: /Block @fatima_z/ }).click()
        await page.getByRole("dialog").getByRole("button", { name: "Block" }).click()
        await page.waitForURL(/\/$/)
        await page.goto("/account/safety")
        await expect(page.getByRole("listitem").filter({ hasText: "@fatima_z" })).toBeVisible()
        await page.getByRole("button", { name: /Unblock/ }).click()
        await expect(page.getByText("You haven't blocked anyone")).toBeVisible()
    })

    test("live notifications reach the browser without buffering", async ({ page }) => {
        // The production server must not compress or hold back the event
        // stream: the ready event arrives at once.
        const firstEvent = await page.evaluate(() => new Promise<string>((resolve, reject) => {
            const source = new EventSource("/api/notifications/stream")
            const timer = setTimeout(() => {
                source.close()
                reject(new Error("no event within 3 seconds"))
            }, 3000)
            source.addEventListener("ready", () => {
                clearTimeout(timer)
                source.close()
                resolve("ready")
            })
        }))
        expect(firstEvent).toBe("ready")
    })
})
