import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { search } from "@/lib/server/search/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "search",
        query: z.strictObject({ q: z.string().trim().min(1).max(80), type: z.enum(["people", "posts"]), cursor: v.cursor.optional(), limit: v.limit() }),
        handle: async ctx => {
            const page = await search(ctx.member(), ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    })
})
