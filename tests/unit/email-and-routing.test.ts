import { describe, expect, it } from "vitest"
import { routeForView, safeNext } from "@/lib/client/routes"
import { renderEmail } from "@/lib/server/mail/templates"
import { excerpt } from "@/lib/server/moderation/notices"

describe("email templates", () => {
    const base = { to: "ana@example.test", displayName: "Ana", token: "t".repeat(43), expiresAt: new Date("2026-12-23T10:00:00Z"), notBefore: new Date("2026-12-25T10:00:00Z") }

    it("puts one-time tokens in the URL fragment, never the query", () => {
        for (const purpose of ["VERIFY_EMAIL", "RESET_PASSWORD", "RECOVER_FACTOR"] as const) {
            const message = renderEmail(purpose, base)
            expect(message.text).toContain(`#token=${base.token}`)
            expect(message.text).not.toContain(`?token=`)
        }
    })

    it("states when a factor recovery link starts working", () => {
        expect(renderEmail("RECOVER_FACTOR", base).text).toContain("2026-12-25 10:00 UTC")
    })

    it("links export notices to the privacy settings page", () => {
        expect(renderEmail("EXPORT_READY", base).text).toContain("http://localhost:3000/account/privacy")
    })

    it("states what a moderator did, when, and the recorded reason (D-36)", () => {
        const at = new Date("2026-12-23T09:30:00Z")
        const hidden = renderEmail("MODERATION_NOTICE", { ...base, notice: { action: "CONTENT_HIDE", target: "comment", excerpt: "my reply", reason: "Personal attack.", at } })
        expect(hidden.subject).toBe("A moderator hid your reply on Mingrove")
        expect(hidden.text).toContain("hid one of your replies on 2026-12-23 09:30 UTC")
        expect(hidden.text).toContain('Your reply:\n"my reply"')
        expect(hidden.text).toContain("The moderator's reason:\nPersonal attack.")
        expect(hidden.text).not.toContain("If this wasn't you")
        const suspended = renderEmail("MODERATION_NOTICE", { ...base, notice: { action: "SUSPEND", target: "account", reason: "Spam.", at } })
        expect(suspended.subject).toBe("Your Mingrove account is suspended")
        expect(suspended.text).toContain("download your data or delete your account")
        expect(() => renderEmail("MODERATION_NOTICE", base)).toThrow()
    })

    it("quotes at most 120 code points of the member's text on one line", () => {
        expect(excerpt("two\n\nlines   here")).toBe("two lines here")
        const long = excerpt("🌿".repeat(200))
        expect(Array.from(long)).toHaveLength(120)
        expect(long.endsWith("…")).toBe(true)
    })
})

describe("client routing", () => {
    it("accepts only same-site relative destinations", () => {
        expect(safeNext("/post/4")).toBe("/post/4")
        for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "/api/auth/logout", "", null]) expect(safeNext(bad)).toBeNull()
    })

    it("routes each authentication state to its next page", () => {
        expect(routeForView({ state: "ANONYMOUS" })).toBe("/login")
        expect(routeForView({ state: "CHALLENGE", next: "ENROLL_MFA", csrfToken: "c", expiresAt: "" })).toBe("/auth/mfa")
        expect(routeForView({ state: "CHALLENGE", next: "VERIFY_FACTOR", csrfToken: "c", expiresAt: "" })).toBe("/auth/challenge")
        expect(routeForView({ state: "CHALLENGE", next: "VERIFY_EMAIL", csrfToken: "c", expiresAt: "" })).toBe("/auth/check-email")
        expect(routeForView({ state: "RESTRICTED", next: "REACTIVATE", csrfToken: "c", expiresAt: "", accountStatus: { lifecycle: "DEACTIVATED", moderation: "CLEAR", deletionGraceEndsAt: null } })).toBe("/account/status")
    })
})
