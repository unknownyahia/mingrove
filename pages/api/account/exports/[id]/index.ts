import { getExport } from "@/lib/server/account/service"
import { AppError } from "@/lib/server/errors"
import { route, spec } from "@/lib/server/http/route"
import { uuidParams } from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "getExport",
        params: uuidParams,
        handle: async ctx => {
            if (ctx.principal.kind === "anonymous") throw new AppError("AUTH_REQUIRED")
            return { data: await getExport(ctx.principal, ctx.params.id) }
        }
    })
})
