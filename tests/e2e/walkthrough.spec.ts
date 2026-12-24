import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { expect, type Locator, type Page, test } from "@playwright/test"
import { DEV_PASSWORD, SCRATCH } from "./env"
import { nextTotpStep, secretOf, signIn, totp, URL_ID } from "./helpers"

// The README's walkthrough, docs/screenshots/walkthrough.gif, recorded from the
// synthetic data the other tests use. It is not part of the suite: after
// `npm run build`, run `npm run walkthrough` (ffmpeg must be installed). Each
// frame is a screenshot held for a set time, so the result does not depend on
// how fast the machine is; a drawn pointer shows where each click lands and a
// caption names what each part shows. The photo is an original illustration
// made for the demo (tests/e2e/fixtures/low-tide.jpg).

test.skip(!process.env.WALKTHROUGH, "Set WALKTHROUGH=1 to record the README walkthrough")

const SIZE = { width: 1200, height: 750 } // the widest layout starts at 1200 px
const PHONE = { width: 390, height: 844 }
const GIF_WIDTH = Number(process.env.WALKTHROUGH_WIDTH ?? 960)
const FRAMES = path.join(SCRATCH, "walkthrough")
const OUTPUT = path.join("docs", "screenshots", "walkthrough.gif")
const PHOTO = path.join("tests", "e2e", "fixtures", "low-tide.jpg")
const POST = "Low tide this morning: herons fishing between the mangrove roots."
const ALT = "A heron wading in shallow water between mangrove trees at sunrise."
const QUESTION = "That light is beautiful. Where is this?"

// A pointer, a click ring and a caption, drawn above the page and ignored by it.
const CAPTION_STYLE = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);max-width:86%;z-index:2147483645;pointer-events:none;"
    + "padding:10px 20px;border-radius:999px;background:rgba(15,28,23,.94);color:#f1f6f3;border:1px solid rgba(255,255,255,.12);"
    + "box-shadow:0 10px 30px rgba(0,0,0,.25);font:600 16px/1.35 var(--font-body, system-ui);letter-spacing:.005em;white-space:nowrap;display:none"
const OVERLAY = `(() => {
    const draw = () => {
        if (document.getElementById("walkthrough-pointer")) return
        const pointer = document.createElement("div")
        pointer.id = "walkthrough-pointer"
        pointer.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px)"
        pointer.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2v16l4.5-4.4 3 7 2.6-1.1-3-6.9H16z" fill="#14211c" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>'
        const ring = document.createElement("div")
        ring.id = "walkthrough-ring"
        ring.style.cssText = "position:fixed;left:0;top:0;width:30px;height:30px;border-radius:50%;border:3px solid #2f8f6b;z-index:2147483646;pointer-events:none;opacity:0"
        const caption = document.createElement("div")
        caption.id = "walkthrough-caption"
        caption.style.cssText = ${JSON.stringify(CAPTION_STYLE)}
        document.documentElement.append(caption, ring, pointer)
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", draw)
    else draw()
})()`

// The phone part is shown on a stage: a page of the app itself, so the caption
// uses the app's fonts, with a phone frame around the phone's screenshots. The
// app's content security policy blocks style attributes in markup, so every
// style here is set from script, as the overlay's are.
function buildStage(captionStyle: string) {
    const stage = document.createElement("div")
    stage.style.cssText = "position:fixed;inset:0;z-index:2147483640;display:flex;justify-content:center;padding-top:22px;"
        + "background:radial-gradient(800px 520px at 50% 30%, #f4f8f5, #dce9e2)"
    const phone = document.createElement("div")
    phone.style.cssText = "width:312px;height:654px;box-sizing:border-box;padding:9px;border-radius:48px;background:#0b100e;"
        + "box-shadow:0 28px 60px rgba(15,28,23,.35), inset 0 0 0 2px #2b3b35"
    const screen = document.createElement("img")
    screen.id = "walkthrough-screen"
    screen.alt = ""
    screen.style.cssText = "display:block;width:294px;height:636px;border-radius:39px;object-fit:cover"
    phone.append(screen)
    stage.append(phone)
    const caption = document.createElement("div")
    caption.id = "walkthrough-caption"
    caption.style.cssText = captionStyle
    document.body.replaceChildren(stage, caption)
}

class Film {
    private frames: Array<{ file: string; seconds: number }> = []
    private at = { x: SIZE.width - 180, y: SIZE.height - 140 }
    private captionText = ""
    private stage: Page | null = null

    constructor(private page: Page) {}

    use(page: Page, stage: Page | null = null) {
        this.page = page
        this.stage = stage
        this.at = { x: page.viewportSize()!.width - 60, y: page.viewportSize()!.height - 120 }
    }

    async hold(ms: number) {
        const file = path.join(FRAMES, `${String(this.frames.length).padStart(4, "0")}.png`)
        if (this.stage) {
            const shot = await this.page.screenshot({ caret: "initial" })
            await this.stage.evaluate(async source => {
                const screen = document.getElementById("walkthrough-screen") as HTMLImageElement
                screen.src = source
                await screen.decode()
            }, `data:image/png;base64,${shot.toString("base64")}`)
            await this.stage.screenshot({ path: file })
        } else {
            await this.page.screenshot({ path: file, caret: "initial" })
        }
        this.frames.push({ file, seconds: ms / 1000 })
    }

    private async draw(ring = false) {
        await this.page.evaluate(({ x, y, ring, caption, onStage }) => {
            const pointer = document.getElementById("walkthrough-pointer")
            if (pointer) pointer.style.transform = `translate(${x - 3}px, ${y - 2}px)`
            const halo = document.getElementById("walkthrough-ring")
            if (halo) {
                halo.style.transform = `translate(${x - 15}px, ${y - 15}px)`
                halo.style.opacity = ring ? "0.9" : "0"
            }
            const label = document.getElementById("walkthrough-caption")
            if (label) {
                label.textContent = caption
                label.style.display = caption && !onStage ? "block" : "none"
            }
        }, { ...this.at, ring, caption: this.captionText, onStage: Boolean(this.stage) })
        if (this.stage) {
            await this.stage.evaluate(caption => {
                const label = document.getElementById("walkthrough-caption")
                if (label) {
                    label.textContent = caption
                    label.style.display = caption ? "block" : "none"
                }
            }, this.captionText)
        }
    }

    async caption(text: string) {
        this.captionText = text
        await this.draw()
    }

    // After a page load the overlay is drawn again, once the page has finished
    // loading its content.
    async arrive() {
        await this.page.waitForLoadState("networkidle")
        await expect(this.page.getByRole("status").filter({ hasText: /^Loading/ })).toHaveCount(0)
        await this.draw()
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
            await this.draw()
            await this.hold(step === steps ? 160 : 40)
        }
    }

    // Shows the click; `act` does something other than a plain click.
    async click(target: Locator, act?: () => Promise<void>) {
        await this.point(target)
        await this.draw(true)
        await this.hold(150)
        await this.draw(false)
        if (act) await act()
        else await target.click()
    }

    async type(target: Locator, text: string, perFrame: number, ms = 60) {
        for (let start = 0; start < text.length; start += perFrame) {
            await target.pressSequentially(text.slice(start, start + perFrame))
            await this.hold(ms)
        }
    }

    // Toasts stay for five seconds; once seen, they are closed off camera so
    // they do not cover the next part.
    async dismissToasts() {
        for (const button of await this.page.locator(".toast-region").getByRole("button", { name: "Dismiss" }).all()) await button.click()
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
        return { seconds: this.frames.reduce((total, frame) => total + frame.seconds, 0), frames: this.frames.length }
    }
}

// Two reports from another member, filed off camera, so the staff queue has
// something in it.
async function fileReports(page: Page) {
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

// Another member likes and answers the new post, off camera, while the film
// watches the notification count change.
async function respond(page: Page) {
    await page.goto("/?feed=latest")
    const post = page.getByRole("article").filter({ hasText: POST }).first()
    await post.getByRole("button", { name: /^Like\./ }).click()
    await expect(post.getByRole("button", { name: /^Unlike\./ })).toBeVisible()
    await post.getByRole("link", { name: /^Replies:/ }).click()
    await page.waitForURL(new RegExp(`/post/${URL_ID}`))
    await page.getByLabel("Reply", { exact: true }).fill(QUESTION)
    await page.getByRole("button", { name: "Reply", exact: true }).click()
    await expect(page.getByText(QUESTION)).toBeVisible()
}

test("records the README walkthrough", async ({ page, browser }) => {
    test.setTimeout(600_000)
    const friendContext = await browser.newContext()
    const friend = await friendContext.newPage()
    await signIn(friend, "layla")
    await fileReports(friend)
    // Enrolling the authenticator happens off camera; the film signs in again.
    await signIn(page, "yahia")
    await page.context().clearCookies()
    await page.setViewportSize(SIZE)
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" })
    await page.addInitScript(OVERLAY)
    rmSync(FRAMES, { recursive: true, force: true })
    mkdirSync(FRAMES, { recursive: true })
    const film = new Film(page)
    const nav = page.getByRole("navigation", { name: "Main" })
    const main = page.getByRole("main")

    // 1. Signing in.
    await page.goto("/login")
    await film.arrive()
    await film.caption("Every account signs in with a password, then a code from an authenticator app")
    await film.hold(1400)
    const email = page.getByLabel("Email")
    await film.click(email)
    await film.type(email, "yahia@mingrove.test", 4)
    const password = page.getByLabel("Password", { exact: true })
    await film.click(password)
    await film.type(password, DEV_PASSWORD, 7)
    await film.click(page.getByRole("button", { name: "Sign in" }))
    await page.waitForURL(/\/auth\/challenge/)
    await film.arrive()
    await film.hold(900)
    await nextTotpStep(page) // each code is accepted once per 30-second step; the wait is not filmed
    const code = page.getByLabel("Authenticator code")
    await film.click(code)
    await film.type(code, totp(secretOf("yahia")), 1, 90)
    await film.click(page.getByRole("button", { name: "Verify" }))
    await page.waitForURL(/\/$/)
    await film.arrive()

    // 2. The feeds.
    await film.caption("Home: posts from the people you follow")
    await film.hold(1500)
    await film.scroll(480, 6)
    await film.hold(700)
    await film.scroll(-480, 4)
    await film.click(page.getByRole("navigation", { name: "Feed" }).getByRole("link", { name: "Latest" }))
    await page.waitForURL(/feed=latest/)
    await film.arrive()
    await film.caption("Latest: everyone's newest posts")
    await film.hold(1300)

    // 3. A post with a photo, which needs a description.
    await film.caption("Posts can carry a photo, and every photo needs a description")
    const composer = page.getByLabel("Share something")
    await film.click(composer)
    await film.type(composer, POST, 6)
    await film.click(page.getByRole("button", { name: "Add an image" }), () => page.getByLabel("Image file").setInputFiles(PHOTO))
    const description = page.getByLabel("Image description")
    await expect(description).toBeVisible()
    await film.hold(800)
    await film.click(description)
    await film.type(description, ALT, 7)
    await film.hold(400)
    await film.click(page.getByRole("button", { name: "Post", exact: true }))
    const mine = page.getByRole("article").filter({ hasText: POST }).first()
    await expect(mine.getByRole("img", { name: ALT })).toBeVisible()
    await film.arrive()
    await film.hold(1800)

    // 4. Notifications arrive while the page is open.
    await film.caption("Notifications arrive live")
    await film.hold(500)
    await respond(friend)
    const bell = nav.getByRole("link", { name: /^Notifications\s*, \d+ unread/ })
    await expect(bell).toBeVisible({ timeout: 15_000 })
    await film.hold(1200)
    await film.click(bell)
    await page.waitForURL(/\/notifications/)
    await film.arrive()
    await film.hold(1600)

    // 5. A conversation.
    await film.caption("Replies keep the conversation under the post")
    await film.click(main.getByRole("button", { name: /replied/ }).first())
    await page.waitForURL(new RegExp(`/post/${URL_ID}`))
    await film.arrive()
    await film.hold(1000)
    const reply = page.getByLabel("Reply", { exact: true })
    await film.click(reply)
    await film.type(reply, "The mangrove reserve, just after sunrise.", 6)
    await film.click(page.getByRole("button", { name: "Reply", exact: true }))
    await expect(page.getByText("The mangrove reserve, just after sunrise.")).toBeVisible()
    await film.hold(1500)

    // 6. Likes and saved posts.
    await film.click(nav.getByRole("link", { name: "Home" }))
    await page.waitForURL(/\/$/)
    await film.arrive()
    await film.caption("Like posts, or save them to read later")
    const other = page.getByRole("article").filter({ hasNot: page.getByText("@yahia") })
        .filter({ has: page.getByRole("button", { name: /^Like\./, pressed: false }) }).first()
    await film.click(other.getByRole("button", { name: /^Like\./ }))
    await film.hold(500)
    await film.click(other.getByRole("button", { name: "Save post" }))
    await film.hold(700)
    await film.click(nav.getByRole("link", { name: "Saved" }))
    await page.waitForURL(/\/bookmarks/)
    await film.arrive()
    await film.hold(1500)

    // 7. People.
    await film.caption("Find people and follow them")
    await film.click(nav.getByRole("link", { name: "Discover" }))
    await page.waitForURL(/\/users/)
    await film.arrive()
    await film.hold(700)
    // Following from the list would drop the member from the suggestions at
    // once, so the film opens their profile and follows there.
    const person = main.locator(".card-list > *").first()
    await film.click(person.getByRole("link").first())
    await page.waitForURL(new RegExp(`/profile/${URL_ID}`))
    await film.arrive()
    await film.hold(700)
    // The button's name ends with the member's name, read only by screen readers.
    await film.click(main.getByRole("button", { name: /^Follow (?!ing)/, pressed: false }))
    await expect(main.getByRole("button", { name: /^Following /, pressed: true })).toBeVisible()
    await film.hold(900)
    await film.caption("Anyone can be muted, blocked or reported")
    await film.hold(800)
    await film.click(main.getByRole("button", { name: /^More actions for @/ }))
    await expect(page.getByRole("menuitem").first()).toBeVisible()
    await film.hold(1700)
    await page.keyboard.press("Escape")

    // 8. Reporting a post.
    await film.click(nav.getByRole("link", { name: "Home" }))
    await page.waitForURL(/\/$/)
    await film.arrive()
    await film.caption("Reports go to the moderators")
    const doubtful = page.getByRole("article").filter({ hasNot: page.getByText("@yahia") }).nth(1)
    await film.click(doubtful.getByRole("button", { name: "More actions" }))
    await film.click(page.getByRole("menuitem", { name: "Report post" }))
    await expect(page.getByRole("button", { name: "Send report" })).toBeVisible()
    await film.hold(700)
    await film.click(page.getByLabel("Harassment"), () => page.getByLabel("Harassment").check())
    await film.click(page.getByRole("button", { name: "Send report" }))
    await expect(page.getByText("Thanks. Our moderators will review your report.")).toBeVisible()
    await film.hold(1500)
    await page.keyboard.press("Escape")
    await film.dismissToasts()

    // 9. Search.
    await film.caption("Search people and posts")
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
    await expect(main.getByText(POST)).toBeVisible()
    await film.hold(1700)

    // 10. One's own trends and the community's statistics.
    await film.click(nav.getByRole("link", { name: "Profile" }))
    await page.waitForURL(new RegExp(`/profile/${URL_ID}`))
    await film.arrive()
    await film.caption("Your profile")
    await film.hold(1100)
    await film.click(main.getByRole("link", { name: "Your activity" }))
    await page.waitForURL(/\/analytics\/me/)
    await film.arrive()
    await film.caption("Your own activity trends, visible only to you")
    await film.hold(900)
    await film.click(main.getByRole("link", { name: "Last 30 days" }))
    await film.arrive()
    await film.hold(1500)
    await film.click(nav.getByRole("link", { name: "Statistics" }))
    await page.waitForURL(/\/stats/)
    await film.arrive()
    await film.caption("Statistics about the whole community")
    await film.hold(1600)

    // 11. Settings.
    await film.click(nav.getByRole("link", { name: "Settings" }))
    await page.waitForURL(/\/account\/settings/)
    await film.arrive()
    const sections = page.getByRole("navigation", { name: "Settings sections" })
    await film.click(sections.getByRole("link", { name: "Security" }))
    await page.waitForURL(/\/account\/security/)
    await film.arrive()
    await film.caption("Security: the authenticator app, the password and every signed-in session")
    await film.hold(1300)
    await film.scroll(360, 5)
    await film.hold(1000)
    await film.click(sections.getByRole("link", { name: "Privacy and data" }))
    await page.waitForURL(/\/account\/privacy/)
    await film.arrive()
    await film.caption("Download all your data, or deactivate or delete your account")
    await film.hold(1300)
    await film.scroll(420, 5)
    await film.hold(1100)

    // 12. Moderation.
    await film.click(nav.getByRole("link", { name: "Staff" }))
    await page.waitForURL(/\/admin\/reports/)
    await film.arrive()
    await expect(main.getByRole("row").filter({ hasText: "Practised the letter" })).toBeVisible()
    await film.caption("Moderators work through a queue of reports")
    await film.hold(1500)
    await film.click(main.getByRole("row").filter({ hasText: "Practised the letter" }).getByRole("link"))
    await page.waitForURL(new RegExp(`/admin/reports/${URL_ID}$`))
    await film.arrive()
    await film.hold(1000)
    await film.caption("Hiding content needs a reason, and the member is told it by email")
    await film.click(main.getByRole("button", { name: "Hide content" }))
    const reason = page.getByLabel("Reason")
    await film.click(reason)
    await film.type(reason, "Advertising, which the community rules do not allow.", 7)
    await film.click(page.getByRole("button", { name: "Hide reported content" }))
    await expect(page.getByRole("button", { name: "Hide reported content" })).toHaveCount(0)
    await film.arrive()
    await film.hold(1700)
    await film.dismissToasts()

    // 13. The other staff tools.
    const staff = page.getByRole("navigation", { name: "Staff sections" })
    await film.click(staff.getByRole("link", { name: "Audit log" }))
    await page.waitForURL(/\/admin\/audit/)
    await film.arrive()
    await film.caption("Every staff action is recorded in the audit log")
    await film.hold(1700)
    await film.click(staff.getByRole("link", { name: "Accounts" }))
    await page.waitForURL(/\/admin\/users/)
    await film.arrive()
    await film.caption("Accounts, roles and suspensions")
    const lookup = main.getByRole("searchbox").or(main.getByRole("textbox")).first()
    await film.click(lookup)
    await film.type(lookup, "layla", 2)
    await lookup.press("Enter")
    await expect(main.getByRole("region", { name: "Accounts" }).getByRole("row").nth(1)).toBeVisible()
    await film.arrive()
    await film.hold(1700)
    await film.click(staff.getByRole("link", { name: "Controls" }))
    await page.waitForURL(/\/admin\/controls/)
    await film.arrive()
    await film.caption("Feature controls pause registration, uploads, search and more")
    await film.hold(1800)

    // 14. Themes.
    await film.click(nav.getByRole("link", { name: "Home" }))
    await page.waitForURL(/\/$/)
    await film.arrive()
    await film.caption("Light and dark themes")
    const theme = page.getByRole("button", { name: /Change theme$/ })
    await film.click(theme)
    await film.hold(300)
    await film.click(theme)
    await film.hold(2000)

    // 15. The same app on a phone, framed on a stage.
    const phoneContext = await browser.newContext({ storageState: await page.context().storageState(), viewport: PHONE, deviceScaleFactor: 2, reducedMotion: "reduce" })
    const phone = await phoneContext.newPage()
    await phone.addInitScript(OVERLAY)
    const stage = await page.context().newPage()
    await stage.setViewportSize(SIZE)
    await stage.goto("/walkthrough-stage")
    await stage.waitForLoadState("networkidle")
    await stage.evaluate(buildStage, CAPTION_STYLE)
    film.use(phone, stage)
    await phone.goto("/?feed=latest")
    await film.arrive()
    await film.caption("The same app on a phone")
    await film.hold(1400)
    await film.scroll(500, 6)
    await film.hold(800)
    await film.scroll(-500, 4)
    const photo = phone.getByRole("article").filter({ hasText: POST }).first()
    await film.click(photo.getByRole("link", { name: /^Replies:/ }))
    await phone.waitForURL(new RegExp(`/post/${URL_ID}`))
    await film.arrive()
    await film.hold(2600)

    const { seconds, frames } = film.render(OUTPUT)
    console.log(`Wrote ${OUTPUT}: ${seconds.toFixed(1)} s, ${frames} frames`)
    await phoneContext.close()
    await friendContext.close()
})
