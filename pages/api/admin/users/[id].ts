import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { changeAccountStatus, getAccountStatus } from "@/lib/server/moderation/admin"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

const Change = z.strictObject({
    moderation: z.enum(["CLEAR", "SUSPENDED"]).optional(),
    role: z.enum(["MEMBER", "MODERATOR", "ADMIN"]).optional(),
    reason: v.text({ min: 1, max: 300, multiline: true }),
    expectedUpdatedAt: v.instant
}).refine(value => (value.moderation === undefined) !== (value.role === undefined), { message: "Change either moderation or role.", path: ["body"] })

export default route({
    GET: spec({
        op: "getAccountStatus",
        params: v.idParams,
        handle: async ctx => {
            ctx.member()
            return { data: await getAccountStatus(ctx.params.id) }
        }
    }),
    PATCH: spec({
        op: "changeAccountStatus",
        params: v.idParams,
        body: Change,
        handle: async ctx => ({ data: await changeAccountStatus(ctx.member(), ctx.params.id, ctx.body) })
    })
})
