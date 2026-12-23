import { z } from "zod"
import { notifyFactorLimit } from "@/lib/server/auth/hooks"
import { verifyFactor } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "verifyFactor",
        body: z.strictObject({ code: v.totpCode }),
        onRateFailure: notifyFactorLimit,
        handle: async ctx => ({ data: await verifyFactor(ctx.challenge(), ctx.body, { res: ctx.res, userAgent: ctx.userAgent }) })
    })
})
