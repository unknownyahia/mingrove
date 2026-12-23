import { z } from "zod"
import { resendVerification } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "resendVerification",
        body: z.strictObject({ email: v.email }),
        handle: async ctx => ({ data: await resendVerification(ctx.body) })
    })
})
