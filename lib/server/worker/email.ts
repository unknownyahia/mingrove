import { getConfig } from "../config"
import { dbNow, lockMembers, withTransaction } from "../db/transaction"
import type { EmailPurpose, JobPayload } from "../jobs"
import { sendMail } from "../mail/mailer"
import { renderEmail } from "../mail/templates"
import { reserve, settle, utcDay, utcMonth } from "../quota"
import { issueToken, rotateTokenSecret } from "../auth/tokens"
import { loadModerationNotice, type ModerationNotice } from "../moderation/notices"
import { type ClaimedJob, PermanentJobError } from "./runner"

// SEND_EMAIL (MINGROVE section 6.1): check current eligibility, reserve the
// environment's email quota, create or refresh the one-time token, commit,
// then deliver outside the transaction. Job payloads never hold tokens.

const SECURITY_PURPOSES = new Set<EmailPurpose>(["VERIFY_EMAIL", "RESET_PASSWORD", "RECOVER_FACTOR", "FACTOR_RECOVERED", "FACTOR_FAILURES"])

export async function handleSendEmail(job: ClaimedJob): Promise<void> {
    const payload = job.payload as Extract<JobPayload, { kind: "SEND_EMAIL" }>
    if (!payload || typeof payload.userId !== "number" || typeof payload.purpose !== "string") throw new PermanentJobError("BAD_PAYLOAD")
    if (payload.purpose === "MODERATION_NOTICE" && typeof payload.actionId !== "string") throw new PermanentJobError("BAD_PAYLOAD")
    const config = getConfig()
    const prepared = await withTransaction(async tx => {
        const user = (await lockMembers(tx, [payload.userId])).get(payload.userId)
        if (!user) return null
        const account = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true, displayName: true } })
        const now = await dbNow(tx)
        let token: string | undefined
        let expiresAt: Date | undefined
        let notBefore: Date | undefined
        let notice: ModerationNotice | undefined
        switch (payload.purpose) {
            case "VERIFY_EMAIL": {
                if (user.lifecycle !== "PENDING_EMAIL") return null
                const issued = await issueToken(tx, user, "VERIFY_EMAIL")
                token = issued.raw
                expiresAt = issued.expiresAt
                break
            }
            case "RESET_PASSWORD": {
                if (user.lifecycle === "PENDING_EMAIL") return null
                const issued = await issueToken(tx, user, "RESET_PASSWORD")
                token = issued.raw
                expiresAt = issued.expiresAt
                break
            }
            case "RECOVER_FACTOR": {
                const outstanding = await tx.accountToken.findFirst({
                    where: { userId: user.id, purpose: "RECOVER_FACTOR", consumedAt: null, invalidatedAt: null, expiresAt: { gt: now } },
                    select: { id: true, notBefore: true, expiresAt: true }
                })
                if (!outstanding) return null
                token = await rotateTokenSecret(tx, outstanding.id)
                notBefore = outstanding.notBefore ?? undefined
                expiresAt = outstanding.expiresAt
                break
            }
            case "EXPORT_READY": {
                const ready = await tx.accountExport.count({ where: { ownerId: user.id, state: "READY" } })
                if (!ready) return null
                break
            }
            case "MODERATION_NOTICE": {
                // Read at send time: a purged account, deleted content or an
                // expired audit row means there is nothing truthful to send.
                if (!user.emailVerifiedAt) return null
                notice = (await loadModerationNotice(tx, user, payload.actionId!)) ?? undefined
                if (!notice) return null
                break
            }
            default:
                break
        }
        const day = utcDay(now)
        const month = utcMonth(now)
        const usableFraction = SECURITY_PURPOSES.has(payload.purpose) ? 1 : 0.8
        const reservationId = await reserve(tx, [
            { scope: "global", subjectKey: "environment", metric: "email.daily", windowStart: day.start, windowEnd: day.end, limit: BigInt(config.QUOTA_EMAIL_DAILY), units: 1n, usableFraction },
            { scope: "global", subjectKey: "environment", metric: "email.monthly", windowStart: month.start, windowEnd: month.end, limit: BigInt(config.QUOTA_EMAIL_MONTHLY), units: 1n, usableFraction }
        ])
        return { to: account.email, displayName: account.displayName, token, expiresAt, notBefore, notice, reservationId }
    }).catch(error => {
        if ((error as { code?: string })?.code === "QUOTA_EXCEEDED") throw Object.assign(new Error("Email quota exhausted"), { code: "QUOTA_EXCEEDED" })
        throw error
    })
    if (!prepared) return
    try {
        await sendMail(renderEmail(payload.purpose, prepared))
    } finally {
        // Delivery outcome may be ambiguous; count the unit either way (conservative).
        await withTransaction(tx => settle(tx, prepared.reservationId))
    }
}
