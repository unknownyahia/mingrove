import { z } from "zod"
import { completeFactorRecovery } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "completeFactorRecovery",
        body: z.strictObject({ token: v.token43, password: v.anyPassword }),
        // The account (and so its password counter) is known only from the token.
        deferRateLimits: ["auth.password.account"],
        handle: async ctx => ({ data: await completeFactorRecovery(ctx.body, { res: ctx.res, userAgent: ctx.userAgent }) })
    })
})
