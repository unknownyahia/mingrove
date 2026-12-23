import { z } from "zod"
import { register } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "register",
        body: z.strictObject({
            username: v.handle,
            displayName: v.displayName.optional(),
            email: v.email,
            password: v.newPassword,
            inviteToken: v.token43.optional()
        }),
        handle: async ctx => ({ data: await register(ctx.body) })
    })
})
