import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { issueInvite, listInvites } from "@/lib/server/moderation/admin"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "listInvites",
        query: z.strictObject({ state: z.enum(["AVAILABLE", "USED", "EXPIRED", "REVOKED"]).optional(), cursor: v.cursor.optional(), limit: v.limit() }),
        handle: async ctx => {
            const page = await listInvites(ctx.member(), ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    }),
    POST: spec({
        op: "issueInvite",
        body: z.strictObject({ intendedEmail: v.email.optional() }),
        handle: async ctx => {
            const result = await issueInvite(ctx.member(), ctx.body, ctx.idempotency())
            return { status: result.status, data: result.data }
        }
    })
})
