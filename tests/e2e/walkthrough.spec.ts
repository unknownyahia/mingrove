import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { expect, type Locator, type Page, test } from "@playwright/test"
import { DEV_PASSWORD, SCRATCH } from "./env"
import { nextTotpStep, secretOf, signIn, totp } from "./helpers"

// The README's walkthrough, docs/screenshots/walkthrough.gif, recorded from the
// synthetic data the other tests use. It is not part of the suite: after
// `npm run build`, run `npm run walkthrough` (ffmpeg must be installed). Each
// frame is a screenshot held for a set time, so the result does not depend on
// how fast the machine is, and a drawn pointer shows where each click lands.

test.skip(!process.env.WALKTHROUGH, "Set WALKTHROUGH=1 to record the README walkthrough")

const SIZE = { width: 1200, height: 750 } // the widest layout starts at 1200 px
const GIF_WIDTH = 960
const FRAMES = path.join(SCRATCH, "walkthrough")
const OUTPUT = path.join("docs", "screenshots", "walkthrough.gif")
const POST = "Low tide this morning: herons fishing between the mangrove roots."

// A pointer and a click ring, drawn above the page and ignored by it.
const POINTER = `(() => {
    const draw = () => {
        if (document.getElementById("walkthrough-pointer")) return
        const pointer = document.createElement("div")
        pointer.id = "walkthrough-pointer"
        pointer.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px)"
        pointer.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2v16l4.5-4.4 3 7 2.6-1.1-3-6.9H16z" fill="#14211c" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>'
        const ring = document.createElement("div")
        ring.id = "walkthrough-ring"
        ring.style.cssText = "position:fixed;left:0;top:0;width:30px;height:30px;border-radius:50%;border:3px solid #2f8f6b;z-index:2147483646;pointer-events:none;opacity:0"
        document.documentElement.append(ring, pointer)
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", draw)
    else draw()
})()`

class Film {
    private frames: Array<{ file: string; seconds: number }> = []
    private at = { x: SIZE.width - 180, y: SIZE.height - 140 }

    constructor(private page: Page) {}

    async hold(ms: number) {
        const file = path.join(FRAMES, `${String(this.frames.length).padStart(4, "0")}.png`)
        await this.page.screenshot({ path: file, caret: "initial" })
        this.frames.push({ file, seconds: ms / 1000 })
    }

    private async place(ring = false) {
        await this.page.evaluate(({ x, y, ring }) => {
            const pointer = document.getElementById("walkthrough-pointer")
            if (pointer) pointer.style.transform = `translate(${x - 3}px, ${y - 2}px)`
            const halo = document.getElementById("walkthrough-ring")
            if (halo) {
                halo.style.transform = `translate(${x - 15}px, ${y - 15}px)`
                halo.style.opacity = ring ? "0.9" : "0"
            }
        }, { ...this.at, ring })
    }

    // After a page load the pointer is drawn again where it was, once the
    // page has finished loading its content.
    async arrive() {
        await this.page.waitForLoadState("networkidle")
        await expect(this.page.getByRole("status").filter({ hasText: /^Loading/ })).toHaveCount(0)
        await this.place()
    }

    async point(target: Locator, steps = 7) {
        await target.scrollIntoViewIfNeeded()
        const box = await target.boundingBox()
        if (!box) throw new Error("The walkthrough's target is not visible")
        const from = this.at
        const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
        for (let step = 1; step <= steps; step++) {
            const t = step / steps
            const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
            this.at = { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased }
            await this.place()
            await this.hold(step === steps ? 160 : 40)
        }
    }

    async click(target: Locator) {
        await this.point(target)
        await this.place(true)
        await this.hold(150)
        await this.place(false)
        await target.click()
    }

    async type(target: Locator, text: string, perFrame: number, ms = 60) {
        for (let start = 0; start < text.length; start += perFrame) {
            await target.pressSequentially(text.slice(start, start + perFrame))
            await this.hold(ms)
        }
    }

    async scroll(distance: number, steps: number) {
        for (let step = 0; step < steps; step++) {
            await this.page.evaluate(top => window.scrollBy({ top, behavior: "instant" }), distance / steps)
            await this.hold(45)
        }
    }

    // One palette for the whole film; only the changed part of each frame is
    // stored, which keeps a mostly still interface small.
    render(output: string) {
        const list = path.join(FRAMES, "frames.txt")
        const last = this.frames[this.frames.length - 1]
        writeFileSync(list, ["ffconcat version 1.0", ...this.frames.flatMap(frame => [`file '${frame.file}'`, `duration ${frame.seconds}`]), `file '${last.file}'`].join("\n"))
        execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-fps_mode", "vfr",
            "-vf", `scale=${GIF_WIDTH}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
            "-loop", "0", output], { stdio: "inherit" })
        return this.frames.reduce((total, frame) => total + frame.seconds, 0)
    }
}

// Two reports from another member, filed off camera, so the staff queue has
// something in it.
async function fileReports(page: Page) {
    await signIn(page, "layla")
    await page.goto("/?feed=latest")
    for (const [author, reason] of [["@khalid", "Spam"], ["@saleh", "Something else"]]) {
        const target = page.getByRole("article").filter({ hasText: author }).first()
        await target.getByRole("button", { name: "More actions" }).click()
        await page.getByRole("menuitem", { name: "Report post" }).click()
        await page.getByLabel(reason).check()
        await page.getByRole("button", { name: "Send report" }).click()
        await expect(page.getByText("Thanks. Our moderators will review your report.")).toBeVisible()
        await page.keyboard.press("Escape")
    }
}

test("records the README walkthrough", async ({ page, browser }) => {
    test.setTimeout(300_000)
    const reporter = await browser.newContext()
    await fileReports(await reporter.newPage())
    await reporter.close()
    // Enrolling the authenticator happens off camera; the film signs in again.
    await signIn(page, "yahia")
    await page.context().clearCookies()
    await page.setViewportSize(SIZE)
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" })
    await page.addInitScript(POINTER)
    rmSync(FRAMES, { recursive: true, force: true })
    mkdirSync(FRAMES, { recursive: true })
    const film = new Film(page)
    const nav = page.getByRole("navigation", { name: "Main" })

    // Sign in: a password, then a code from the authenticator app (D-21).
    await page.goto("/login")
    await film.arrive()
    await film.hold(900)
    const email = page.getByLabel("Email")
    await film.click(email)
    await film.type(email, "yahia@mingrove.test", 4)
    const password = page.getByLabel("Password", { exact: true })
    await film.click(password)
    await film.type(password, DEV_PASSWORD, 7)
    await film.click(page.getByRole("button", { name: "Sign in" }))
    await page.waitForURL(/\/auth\/challenge/)
    await film.arrive()
    await film.hold(800)
    await nextTotpStep(page) // each code is accepted once per 30-second step; the wait is not filmed
    const code = page.getByLabel("Authenticator code")
    await film.click(code)
    await film.type(code, totp(secretOf("yahia")), 1, 90)
    await film.click(page.getByRole("button", { name: "Verify" }))
    await page.waitForURL(/\/$/)
    await film.arrive()
    await film.hold(1200)

    // The feed, a new post and a like.
    await film.scroll(420, 6)
    await film.hold(600)
    await film.scroll(-420, 4)
    const composer = page.getByLabel("Share something")
    await film.click(composer)
    await film.type(composer, POST, 5)
    await film.hold(300)
    await film.click(page.getByRole("button", { name: "Post", exact: true }))
    await expect(page.getByText(POST)).toBeVisible()
    await film.hold(1300)
    await film.click(page.getByRole("button", { name: /^Like\./ }).nth(1))
    await expect(page.getByRole("button", { name: /^Unlike\./ }).first()).toBeVisible()
    await film.hold(900)

    // A conversation.
    await film.click(page.getByRole("link", { name: /^Replies: [1-9]/ }).first())
    await page.waitForURL(/\/post\/\d+/)
    await film.arrive()
    await film.hold(1300)

    // Finding people and following one.
    await film.click(nav.getByRole("link", { name: "Discover" }))
    await page.waitForURL(/\/users/)
    await film.arrive()
    await film.hold(500)
    // The button's name ends with the member's name, read only by screen readers.
    await film.click(page.getByRole("button", { name: /^Follow (?!ing)/, pressed: false }).first())
    await expect(page.getByRole("button", { name: /^Following /, pressed: true }).first()).toBeVisible()
    await film.hold(900)

    // One's own profile and activity trends (P-040).
    await film.click(nav.getByRole("link", { name: "Profile" }))
    await page.waitForURL(/\/profile\/\d+/)
    await film.arrive()
    await film.hold(800)
    await film.click(page.getByRole("link", { name: "Your activity" }))
    await page.waitForURL(/\/analytics\/me/)
    await film.arrive()
    await film.hold(1700)

    // Notifications and search.
    await film.click(nav.getByRole("link", { name: /^Notifications/ }))
    await page.waitForURL(/\/notifications/)
    await film.arrive()
    await film.hold(1100)
    await film.click(nav.getByRole("link", { name: "Search" }))
    await page.waitForURL(/\/search/)
    await film.arrive()
    await film.click(page.getByRole("navigation", { name: "Result type" }).getByRole("link", { name: "Posts" }))
    await page.waitForURL(/type=posts/)
    await film.arrive()
    const query = page.getByLabel("Search Mingrove")
    await film.click(query)
    await film.type(query, "mangrove", 2)
    await query.press("Enter")
    await page.waitForURL(/q=mangrove/)
    await film.arrive()
    await expect(page.getByText(POST)).toBeVisible()
    await film.hold(1400)

    // Staff: the report queue.
    await film.click(nav.getByRole("link", { name: "Staff" }))
    await page.waitForURL(/\/admin\/reports/)
    await film.arrive()
    await expect(page.getByRole("main").getByRole("row")).toHaveCount(3) // a header and the two reports
    await film.hold(1600)

    // The same page in the dark theme (system, then light, then dark).
    const theme = page.getByRole("button", { name: /Change theme$/ })
    await film.click(theme)
    await film.hold(300)
    await film.click(theme)
    await film.hold(2200)

    const seconds = film.render(OUTPUT)
    console.log(`Wrote ${OUTPUT}: ${seconds.toFixed(1)} s`)
})
