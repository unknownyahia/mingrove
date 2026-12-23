import { route, spec } from "@/lib/server/http/route"
import { markAllRead } from "@/lib/server/notifications/service"
import { emptyBody } from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "markAllNotificationsRead",
        body: emptyBody,
        handle: async ctx => ({ data: await markAllRead(ctx.member()) })
    })
})
