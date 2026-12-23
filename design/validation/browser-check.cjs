const assert = require("node:assert/strict")
const { chromium } = require("playwright-core")

// The browser connects to the loopback-published disposable Docker proof app.
async function main() {
    const url = new URL(process.env.PROOF_URL)
    assert(["127.0.0.1", "localhost"].includes(url.hostname), "Use a local proof URL")
    const browser = await chromium.launch({
        headless: true,
        ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : { channel: "chrome" })
    })
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
        const response = await page.goto(url.href)
        assert(response.ok())
        await page.getByRole("button", { name: "Run compatibility checks" }).click()
        await page.getByRole("status").filter({ hasText: "Compatibility checks passed" }).waitFor({ timeout: 15000 })
        const image = page.getByAltText("Processed fixture image")
        await image.waitFor()
        await page.waitForFunction(() => {
            const thumbnail = document.querySelector('img[alt="Processed fixture image"]')
            return thumbnail?.complete && thumbnail.naturalWidth === 16
        })
        assert.equal(await page.locator("li").count(), 4)
        console.log("PASS browser renders production Pages Router app, calls typed API, displays generated image and all four check results")
    } finally { await browser.close() }
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
