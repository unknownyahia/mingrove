import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { revokeSessionsAsAdmin } from "@/lib/server/moderation/admin"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

const Body = z.strictObject({
    userId: v.idNumber.optional(),
    all: z.literal(true).optional(),
    reason: v.text({ min: 1, max: 300, multiline: true })
}).refine(value => (value.userId === undefined) !== (value.all === undefined), { message: "Give exactly one of userId or all.", path: ["body"] })

export default route({
    POST: spec({
        op: "revokeSessionsAsAdmin",
        body: Body,
        handle: async ctx => ({ data: await revokeSessionsAsAdmin(ctx.member(), ctx.body) })
    })
})
