import { logoutAll } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import { emptyBody } from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "logoutAll",
        body: emptyBody,
        handle: async ctx => {
            // The browser drops cached member responses for this origin (ASVS 14.3.1).
            ctx.res.setHeader("Clear-Site-Data", "\"cache\"")
            return { data: await logoutAll(ctx.member(), { res: ctx.res, userAgent: ctx.userAgent }) }
        }
    })
})
