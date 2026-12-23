import { z } from "zod"
import { resetPassword } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "resetPassword",
        body: z.strictObject({ token: v.token43, newPassword: v.newPassword }),
        handle: async ctx => ({ data: await resetPassword(ctx.body, { res: ctx.res, userAgent: ctx.userAgent }) })
    })
})
