import { z } from "zod"
import { requestDeletion } from "@/lib/server/account/service"
import { AppError } from "@/lib/server/errors"
import { route, spec } from "@/lib/server/http/route"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "requestDeletion",
        body: z.strictObject({ confirm: z.literal("DELETE") }),
        handle: async ctx => {
            if (ctx.principal.kind === "anonymous") throw new AppError("AUTH_REQUIRED")
            const result = await requestDeletion(ctx.principal, ctx.res)
            return { status: result.status, data: result.data }
        }
    })
})
