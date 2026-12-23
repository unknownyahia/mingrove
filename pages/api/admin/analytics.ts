import { z } from "zod"
import { operationalAnalytics } from "@/lib/server/analytics/service"
import { route, spec } from "@/lib/server/http/route"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "getOperationalAnalytics",
        query: z.strictObject({ range: z.enum(["7", "30", "90"]), timezone: z.string().max(64).optional() }),
        handle: async ctx => {
            ctx.member()
            return { data: await operationalAnalytics(ctx.query.range, ctx.query.timezone ?? "UTC") }
        }
    })
})
