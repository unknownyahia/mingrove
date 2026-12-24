import { expect, test } from "@playwright/test"
import { expectAccessible, signIn } from "./helpers"

test.describe("staff tools", () => {
    test("a member's report reaches the queue and is resolved", async ({ browser }) => {
        const memberContext = await browser.newContext()
        const member = await memberContext.newPage()
        await signIn(member, "noura")
        await member.goto("/?feed=latest")
        const target = member.getByRole("article").filter({ hasText: "@khalid" }).first()
        await target.getByRole("button", { name: "More actions" }).click()
        await member.getByRole("menuitem", { name: "Report post" }).click()
        await member.getByLabel("Spam").check()
        await member.getByLabel("Details (optional)").fill("Reported by the end-to-end test.")
        await member.getByRole("button", { name: "Send report" }).click()
        await expect(member.getByText("Thanks. Our moderators will review your report.")).toBeVisible()
        await memberContext.close()

        const staffContext = await browser.newContext()
        const staff = await staffContext.newPage()
        await signIn(staff, "yahia")
        await staff.getByRole("link", { name: "Staff" }).click()
        await staff.waitForURL(/\/admin\/reports/)
        await expectAccessible(staff, "report queue")
        await staff.getByRole("row").filter({ hasText: "Reported by the end-to-end test." }).or(staff.getByRole("row").filter({ hasText: "Spam" })).first().getByRole("link").click()
        await expect(staff.getByText("Reported by the end-to-end test.")).toBeVisible()
        await expectAccessible(staff, "report detail")
        await staff.getByRole("button", { name: "Resolve" }).click()
        // Resolving needs a note (D-37): the button stays disabled until there is one.
        await expect(staff.getByRole("dialog").getByRole("button", { name: "Resolve report" })).toBeDisabled()
        await staff.getByRole("dialog").getByLabel("Note", { exact: true }).fill("Checked; no further action.")
        await staff.getByRole("dialog").getByRole("button", { name: "Resolve report" }).click()
        await expect(staff.getByText("Report resolved.")).toBeVisible()
        await staffContext.close()
    })

    test("administrators issue invitations and see the audit trail", async ({ page }) => {
        await signIn(page, "yahia")
        await page.goto("/admin/invites")
        await page.getByRole("button", { name: "Create invitation" }).click()
        await expect(page.getByText("Share this link. It's shown only once.")).toBeVisible()
        await expect(page.locator("code.secret")).toContainText("/register#invite=")
        await page.goto("/admin/users?q=noura")
        await expect(page.getByRole("row").filter({ hasText: "@noura" })).toBeVisible()
        await page.goto("/admin/audit")
        await expect(page.getByRole("cell", { name: "ACCOUNT_LOOKUP" }).first()).toBeVisible()
        await expect(page.getByRole("cell", { name: /INVITE/ }).first()).toBeVisible()
        // A target is shown once, as its typed reference such as "invite:12" (P-041).
        for (const target of await page.getByRole("region", { name: "Audit log" }).locator("tbody tr td:nth-child(4)").allInnerTexts()) {
            expect(target).not.toMatch(/^(\w+)\s+\1:/)
        }
        for (const path of ["/admin/controls", "/admin/analytics", "/admin/invites", "/admin/audit"]) {
            await page.goto(path)
            await page.waitForLoadState("networkidle")
            await expectAccessible(page, path)
        }
    })

    test("members can't open staff pages", async ({ page }) => {
        await signIn(page, "khalid")
        const response = await page.goto("/admin/reports")
        expect(response?.status()).toBe(404)
        expect((await page.request.get("/api/admin/reports")).status()).toBe(403)
    })
})
