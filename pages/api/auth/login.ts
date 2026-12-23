import { z } from "zod"
import { login } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "login",
        body: z.strictObject({ email: v.email, password: v.anyPassword }),
        handle: async ctx => ({ data: await login(ctx.body, { res: ctx.res, userAgent: ctx.userAgent }) })
    })
})
