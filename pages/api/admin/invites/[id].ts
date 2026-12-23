import { route, spec } from "@/lib/server/http/route"
import { revokeInvite } from "@/lib/server/moderation/admin"
import { uuidParams } from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    DELETE: spec({
        op: "revokeInvite",
        params: uuidParams,
        handle: async ctx => ({ data: await revokeInvite(ctx.member(), ctx.params.id) })
    })
})
