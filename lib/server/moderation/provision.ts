import { consumeUserChallenges, revokeUserSessions } from "../auth/sessions"
import { db } from "../db/prisma"
import { ADVISORY, advisoryXactLock, lockMembers, withTransaction } from "../db/transaction"
import { appendJournal, journalScope } from "../privacyJournal"
import { normalizeEmail } from "../text"
import { writeAudit } from "./audit"

// D-15 administrator bootstrap. Promotes an existing ACTIVE, verified,
// MFA-enrolled account to ADMIN when no administrator exists yet. It never
// creates an account or handles a password.
export async function provisionAdministrator(emailInput: string): Promise<{ userId: number }> {
    const email = normalizeEmail(emailInput)
    const found = await db().user.findUnique({ where: { email }, select: { id: true } })
    if (!found) throw new Error("No account with that email. Register it, verify the email and set up an authenticator first.")
    return withTransaction(async tx => {
        await advisoryXactLock(tx, ADVISORY.lastAdministrator)
        if ((await tx.user.count({ where: { role: "ADMIN" } })) > 0) throw new Error("An administrator already exists; use the admin interface to change roles.")
        const user = (await lockMembers(tx, [found.id])).get(found.id)
        if (!user || user.lifecycle !== "ACTIVE" || user.moderation !== "CLEAR" || !user.emailVerifiedAt) {
            throw new Error("The account must be active, verified and not suspended.")
        }
        if ((await tx.mfaEnrollment.count({ where: { userId: user.id, state: "ACTIVE" } })) === 0) throw new Error("The account must have its authenticator set up.")
        await tx.user.update({ where: { id: user.id }, data: { role: "ADMIN", authVersion: { increment: 1 } } })
        await revokeUserSessions(tx, user.id)
        await consumeUserChallenges(tx, user.id)
        const actionId = await writeAudit(tx, { actor: null, action: "ADMIN_BOOTSTRAP", targetKind: "account", targetRef: `user:${user.identityKey}` })
        await appendJournal(tx, journalScope.account(user.identityKey), "ACCOUNT_STATE", { lifecycle: "ACTIVE", moderation: "CLEAR", role: "ADMIN", by: "system", actionId })
        return { userId: user.id }
    })
}
