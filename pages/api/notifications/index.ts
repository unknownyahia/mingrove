import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { listNotifications } from "@/lib/server/notifications/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "listNotifications",
        query: z.strictObject({ filter: z.enum(["all", "unread"]).optional(), cursor: v.cursor.optional(), limit: v.limit() }),
        handle: async ctx => {
            const page = await listNotifications(ctx.member(), ctx.query)
            return { data: { items: page.items, unreadCount: page.unreadCount }, nextCursor: page.nextCursor }
        }
    })
})
