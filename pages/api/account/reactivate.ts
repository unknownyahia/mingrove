import { reactivateAccount } from "@/lib/server/account/service"
import { route, spec } from "@/lib/server/http/route"
import { emptyBody } from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "reactivateAccount",
        body: emptyBody,
        handle: async ctx => ({ data: await reactivateAccount(ctx.challenge(), { res: ctx.res, userAgent: ctx.userAgent }) })
    })
})
