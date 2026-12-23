import { deleteComment } from "@/lib/server/comments/service"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    DELETE: spec({
        op: "deleteComment",
        params: v.idParams,
        handle: async ctx => ({ data: await deleteComment(ctx.member(), ctx.params.id) })
    })
})
