import { listSessions } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "listSessions",
        handle: async ctx => ({ data: await listSessions(ctx.member()) })
    })
})
