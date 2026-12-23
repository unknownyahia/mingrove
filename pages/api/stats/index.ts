import { route, spec } from "@/lib/server/http/route"
import { getCommunityStats } from "@/lib/server/stats/service"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "getCommunityStats",
        handle: async ctx => {
            ctx.member()
            return { data: await getCommunityStats() }
        }
    })
})
