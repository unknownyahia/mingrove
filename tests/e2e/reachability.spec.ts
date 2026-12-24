import { readdirSync, statSync } from "node:fs"
import path from "node:path"
import { expect, test } from "@playwright/test"
import { signIn, URL_ID } from "./helpers"

// Every page people use can be reached by following links from the home page.
// A page that opens only when its address is typed is a page nobody finds: the
// member trends page was one until the profile linked to it (P-040). The crawl
// signs in as an administrator, so staff pages count too, and opens up to three
// pages of each kind that has an id (posts, profiles, reports), because some
// links appear only there.

// Pages that a flow opens rather than a link: signing in and its steps, account
// recovery, error pages, the restricted-account page and the /profile shortcut.
const FLOW_PAGES = ["/404", "/500", "/login", "/register", "/forgot-password", "/reset-password", "/verify-email",
    "/auth/challenge", "/auth/check-email", "/auth/mfa", "/auth/recover-factor", "/account/status", "/profile"]

function pageRoutes(dir = "pages"): string[] {
    return readdirSync(dir).flatMap(name => {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) return name === "api" ? [] : pageRoutes(full)
        if (!name.endsWith(".tsx") || name.startsWith("_") || name.includes("[")) return []
        const route = path.relative("pages", full).replace(/\.tsx$/, "").replace(/(^|\/)index$/, "")
        return [`/${route}`]
    })
}

test("every page can be reached by following links from the home page", async ({ page }) => {
    test.setTimeout(240_000)
    await signIn(page, "yahia")
    const expected = pageRoutes().filter(route => !FLOW_PAGES.includes(route))
    expect(expected).toContain("/analytics/me")
    const seen = new Set<string>()
    const opened = new Map<string, number>()
    const queue = ["/"]
    while (queue.length) {
        const route = queue.shift()!
        seen.add(route)
        await page.goto(route)
        await page.waitForLoadState("networkidle")
        const origin = new URL(page.url()).origin
        const hrefs = await page.locator("a[href]").evaluateAll(links => links.map(link => (link as HTMLAnchorElement).href))
        for (const href of hrefs) {
            const url = new URL(href)
            const next = url.pathname.replace(/(.)\/$/, "$1")
            if (url.origin !== origin || next.startsWith("/api/") || FLOW_PAGES.includes(next) || seen.has(next) || queue.includes(next)) continue
            const kind = next.replace(new RegExp(`/${URL_ID}(?=/|$)`, "g"), "/:id")
            if (kind !== next) {
                const count = opened.get(kind) ?? 0
                if (count >= 3) continue
                opened.set(kind, count + 1)
            }
            queue.push(next)
        }
    }
    expect(expected.filter(route => !seen.has(route)), "pages that no link leads to").toEqual([])
})
