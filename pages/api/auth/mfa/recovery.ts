import { z } from "zod"
import { notifyFactorLimit } from "@/lib/server/auth/hooks"
import { redeemRecoveryCode } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "useRecoveryCode",
        body: z.strictObject({ recoveryCode: z.string().min(10).max(32) }),
        onRateFailure: notifyFactorLimit,
        handle: async ctx => ({ data: await redeemRecoveryCode(ctx.challenge(), ctx.body, { res: ctx.res, userAgent: ctx.userAgent }) })
    })
})
