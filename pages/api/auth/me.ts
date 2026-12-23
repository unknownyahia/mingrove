import { ANONYMOUS, viewForCredentials } from "@/lib/server/auth/view"
import { route, spec } from "@/lib/server/http/route"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "getAuthView",
        handle: async ctx => ({ data: ctx.credentials ? await viewForCredentials(ctx.credentials) : ANONYMOUS })
    })
})
