import { z } from "zod"
import { changePassword } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "changePassword",
        body: z.strictObject({ currentPassword: v.anyPassword, newPassword: v.newPassword }),
        handle: async ctx => ({ data: await changePassword(ctx.member(), ctx.body, { res: ctx.res, userAgent: ctx.userAgent }) })
    })
})
