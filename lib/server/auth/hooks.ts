import { withTransaction } from "../db/transaction"
import { enqueueJob, jobKeys } from "../jobs"
import type { RouteContext } from "../http/route"
import { RATE_RULES, type RateScope } from "../rateLimit"

// D-02: when an account reaches its second-factor failure limit, the member is
// emailed once for that window.
export async function notifyFactorLimit(ctx: RouteContext<unknown, unknown, unknown>, scope: RateScope, count: number) {
    if (scope !== "auth.factor.account" || count !== RATE_RULES[scope].limit) return
    const principal = ctx.principal
    if (principal.kind !== "challenge" && principal.kind !== "member") return
    const userId = principal.user.id
    await withTransaction(tx => enqueueJob(tx, { kind: "SEND_EMAIL", userId, purpose: "FACTOR_FAILURES" }, { dedupeKey: jobKeys.email("FACTOR_FAILURES", userId) }))
}
