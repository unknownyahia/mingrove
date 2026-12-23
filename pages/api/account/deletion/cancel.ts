import { cancelDeletion } from "@/lib/server/account/service"
import { route, spec } from "@/lib/server/http/route"
import { emptyBody } from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "cancelDeletion",
        body: emptyBody,
        handle: async ctx => ({ data: await cancelDeletion(ctx.challenge(), { res: ctx.res, userAgent: ctx.userAgent }) })
    })
})
