import { revokeSession } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import { uuidParams } from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    DELETE: spec({
        op: "revokeSession",
        params: uuidParams,
        handle: async ctx => ({ data: await revokeSession(ctx.member(), ctx.params.id, { res: ctx.res, userAgent: ctx.userAgent }) })
    })
})
