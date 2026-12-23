import { z } from "zod"
import { verifyEmail } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "verifyEmail",
        body: z.strictObject({ token: v.token43 }),
        handle: async ctx => ({ data: await verifyEmail(ctx.body) })
    })
})
