import { downloadExport } from "@/lib/server/account/service"
import { AppError } from "@/lib/server/errors"
import { route, spec, STREAMED } from "@/lib/server/http/route"
import { uuidParams } from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "downloadExport",
        params: uuidParams,
        handle: async ctx => {
            if (ctx.principal.kind === "anonymous") throw new AppError("AUTH_REQUIRED")
            await downloadExport(ctx.principal, ctx.params.id, ctx.res)
            return STREAMED
        }
    })
})
