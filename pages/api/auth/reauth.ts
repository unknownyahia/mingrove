import { z } from "zod"
import { reauthenticate } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "reauthenticate",
        body: z.strictObject({ currentPassword: v.anyPassword }),
        handle: async ctx => ({ data: await reauthenticate(ctx.member(), ctx.body, { res: ctx.res, userAgent: ctx.userAgent }) })
    })
})
