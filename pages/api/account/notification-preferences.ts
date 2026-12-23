import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { getPreferences, updatePreferences } from "@/lib/server/notifications/service"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "getNotificationPreferences",
        handle: async ctx => ({ data: await getPreferences(ctx.member()) })
    }),
    PATCH: spec({
        op: "updateNotificationPreferences",
        body: z.strictObject({ likes: z.boolean().optional(), comments: z.boolean().optional(), follows: z.boolean().optional(), pauseAll: z.boolean().optional() }),
        handle: async ctx => ({ data: await updatePreferences(ctx.member(), ctx.body) })
    })
})
