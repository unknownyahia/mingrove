import { getConfig } from "../config"
import type { EmailPurpose } from "../jobs"
import type { ModerationNotice } from "../moderation/notices"
import type { MailMessage } from "./mailer"

// Email copy. Tokens travel only in the URL fragment, which browsers do not
// send to the server or to third parties; the landing page reads and clears it.

export interface TemplateInput {
    to: string
    displayName: string
    token?: string
    notBefore?: Date
    expiresAt?: Date
    notice?: ModerationNotice
}

function link(path: string, token?: string) {
    const base = getConfig().APP_URL.replace(/\/$/, "")
    return token ? `${base}${path}#token=${token}` : `${base}${path}`
}

function when(date: Date | undefined) {
    return date ? `${date.toISOString().replace("T", " ").slice(0, 16)} UTC` : ""
}

const SIGNATURE = "\n\n— Mingrove\nYou received this because of an action on your Mingrove account. If this wasn't you, you can ignore this email."
const NOTICE_SIGNATURE = "\n\n— Mingrove\nYou received this because a Mingrove moderator acted on your account or your content."

// Moderation notices (D-36): what happened, when, and the reason staff recorded.
// The quoted text is the member's own; the moderator and any reporter are not named.
function moderationNotice(hello: string, to: string, notice: ModerationNotice): MailMessage {
    const noun = notice.target === "comment" ? "reply" : "post"
    const quoted = notice.excerpt ? `\n\nYour ${noun}:\n"${notice.excerpt}"` : ""
    const reason = `\n\nThe moderator's reason:\n${notice.reason}`
    switch (notice.action) {
        case "CONTENT_HIDE":
            return {
                to,
                subject: `A moderator hid your ${noun} on Mingrove`,
                text: `${hello}A Mingrove moderator hid one of your ${noun === "reply" ? "replies" : "posts"} on ${when(notice.at)}. Other members can no longer see it.${quoted}${reason}\n\nIt is still in your data export (${link("/account/privacy")}). If a moderator restores it, we'll email you again.${NOTICE_SIGNATURE}`
            }
        case "CONTENT_RESTORE":
            return {
                to,
                subject: `A moderator restored your ${noun} on Mingrove`,
                text: `${hello}A Mingrove moderator made one of your ${noun === "reply" ? "replies" : "posts"} visible again on ${when(notice.at)}.${quoted}${reason}${NOTICE_SIGNATURE}`
            }
        case "SUSPEND":
            return {
                to,
                subject: "Your Mingrove account is suspended",
                text: `${hello}A Mingrove moderator suspended your account on ${when(notice.at)}. While it is suspended you can't post or interact, and other members can't see your profile or posts. You can still sign in to download your data or delete your account: ${link("/login")}${reason}\n\nIf the suspension is lifted, we'll email you again.${NOTICE_SIGNATURE}`
            }
        case "UNSUSPEND":
            return {
                to,
                subject: "Your Mingrove account is no longer suspended",
                text: `${hello}A Mingrove moderator lifted the suspension on your account on ${when(notice.at)}. You can post and interact again.${reason}${NOTICE_SIGNATURE}`
            }
    }
}

export function renderEmail(purpose: EmailPurpose, input: TemplateInput): MailMessage {
    const hello = `Hello ${input.displayName},\n\n`
    switch (purpose) {
        case "VERIFY_EMAIL":
            return {
                to: input.to,
                subject: "Confirm your email for Mingrove",
                text: `${hello}Confirm your email address to finish creating your account:\n\n${link("/verify-email", input.token)}\n\nThe link works once and expires at ${when(input.expiresAt)}.${SIGNATURE}`
            }
        case "RESET_PASSWORD":
            return {
                to: input.to,
                subject: "Reset your Mingrove password",
                text: `${hello}Use this link to choose a new password:\n\n${link("/reset-password", input.token)}\n\nThe link works once and expires at ${when(input.expiresAt)}. Your authenticator app stays set up. Resetting your password signs you out everywhere.${SIGNATURE}`
            }
        case "RECOVER_FACTOR":
            return {
                to: input.to,
                subject: "Authenticator recovery started on your Mingrove account",
                text: `${hello}Someone who knows your password asked to recover access without your authenticator app or recovery codes.\n\nIf this was you, open this link after ${when(input.notBefore)} and enter your password. You'll then set up your authenticator again:\n\n${link("/auth/recover-factor", input.token)}\n\nIf this wasn't you, sign in normally with your authenticator app: that cancels the request. Then change your password.${SIGNATURE}`
            }
        case "FACTOR_RECOVERED":
            return {
                to: input.to,
                subject: "Your Mingrove authenticator was reset",
                text: `${hello}Your authenticator app and recovery codes were removed after an account recovery, and you were signed out everywhere. The next time you sign in you'll set up your authenticator again.\n\nIf you didn't do this, reset your password now: ${link("/forgot-password")}${SIGNATURE}`
            }
        case "FACTOR_FAILURES":
            return {
                to: input.to,
                subject: "Several wrong sign-in codes on your Mingrove account",
                text: `${hello}There were several wrong authenticator or recovery codes for your account in the last 15 minutes, so code entry is paused for a while. Someone may know your password.\n\nIf this wasn't you, change your password: ${link("/forgot-password")}${SIGNATURE}`
            }
        case "EXPORT_READY":
            return {
                to: input.to,
                subject: "Your Mingrove data export is ready",
                text: `${hello}Your data export is ready. Download it from your privacy settings within 24 hours:\n\n${link("/account/privacy")}${SIGNATURE}`
            }
        case "MODERATION_NOTICE":
            if (!input.notice) throw new Error("A moderation notice needs its action")
            return moderationNotice(hello, input.to, input.notice)
        case "RESTORE_NOTICE":
            return {
                to: input.to,
                subject: "Mingrove was restored from a backup",
                text: `${hello}Mingrove was restored from a backup. Your privacy choices were reapplied and you were signed out. If you changed something in the last few minutes before the restore, please check it again.${SIGNATURE}`
            }
    }
}
