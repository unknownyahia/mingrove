import { route, spec } from "@/lib/server/http/route"
import { markRead } from "@/lib/server/notifications/service"
import { emptyBody, uuidParams } from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    PATCH: spec({
        op: "markNotificationRead",
        params: uuidParams,
        body: emptyBody,
        handle: async ctx => ({ data: await markRead(ctx.member(), ctx.params.id) })
    })
})
