import { z } from "zod"
import { ownAnalytics } from "@/lib/server/analytics/service"
import { route, spec } from "@/lib/server/http/route"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "getOwnAnalytics",
        query: z.strictObject({ range: z.enum(["7", "30", "90"]), timezone: z.string().max(64).optional() }),
        handle: async ctx => ({ data: await ownAnalytics(ctx.member(), ctx.query.range, ctx.query.timezone ?? "UTC") })
    })
})
