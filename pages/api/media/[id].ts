import { z } from "zod"
import { route, spec, STREAMED } from "@/lib/server/http/route"
import { deliverMedia } from "@/lib/server/media/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "getMedia",
        params: v.uuidParams,
        query: z.strictObject({ variant: z.enum(["small", "large"]).optional() }),
        handle: async ctx => {
            const ifNoneMatch = ctx.req.headers["if-none-match"]
            await deliverMedia(ctx.member(), ctx.params.id, ctx.query.variant ?? "small", Array.isArray(ifNoneMatch) ? ifNoneMatch[0] : ifNoneMatch, ctx.res)
            return STREAMED
        }
    })
})
