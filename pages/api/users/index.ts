import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { listMembers } from "@/lib/server/members/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

const Query = z.strictObject({
    q: z.string().max(80).optional(),
    mode: z.enum(["people", "suggested"]).optional(),
    cursor: v.cursor.optional(),
    limit: v.optionalLimit(50)
}).refine(value => value.mode !== "suggested" || !value.limit || value.limit <= 10, { message: "At most 10 suggestions.", path: ["limit"] })

export default route({
    GET: spec({
        op: "listMembers",
        query: Query,
        handle: async ctx => {
            const page = await listMembers(ctx.member(), ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    })
})
