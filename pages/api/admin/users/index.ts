import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { searchAccounts } from "@/lib/server/moderation/admin"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "searchAccounts",
        query: z.strictObject({ q: z.string().trim().min(2).max(80), cursor: v.cursor.optional(), limit: v.limit() }),
        handle: async ctx => {
            const page = await searchAccounts(ctx.member(), ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    })
})
