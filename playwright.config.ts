import { defineConfig, devices } from "@playwright/test"
import { E2E_BASE } from "./tests/e2e/env"

// End-to-end tests (WP9 acceptance): a production build served by `next
// start` against a fresh, seeded database (tests/e2e/global-setup.ts starts
// both). Run `npm run build` first.
// PLAYWRIGHT_CHROMIUM_EXECUTABLE points at a system Chrome where the
// Playwright browser download is unavailable.

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE

export default defineConfig({
    testDir: "tests/e2e",
    globalSetup: "./tests/e2e/global-setup.ts",
    fullyParallel: false,
    workers: 1,
    forbidOnly: Boolean(process.env.CI),
    retries: process.env.CI ? 1 : 0,
    timeout: 90_000,
    expect: { timeout: 10_000 },
    reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
    use: {
        baseURL: E2E_BASE,
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
        launchOptions: executablePath ? { executablePath, args: ["--no-sandbox"] } : undefined
    },
    projects: [
        { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 900 } }, testIgnore: /mobile\.spec/ },
        { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec/ }
    ]
})
