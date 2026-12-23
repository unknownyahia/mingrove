import { route, spec } from "@/lib/server/http/route"
import { listFollowing } from "@/lib/server/members/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "listFollowing",
        params: v.idParams,
        query: v.pageQuery,
        handle: async ctx => {
            const page = await listFollowing(ctx.member(), ctx.params.id, ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    })
})
