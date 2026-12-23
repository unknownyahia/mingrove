import { startFactorRecovery } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import { emptyBody } from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "startFactorRecovery",
        body: emptyBody,
        handle: async ctx => ({ data: await startFactorRecovery(ctx.challenge()) })
    })
})
