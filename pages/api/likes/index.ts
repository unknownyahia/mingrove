import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { clearLike, setLike } from "@/lib/server/social/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "setLike",
        body: z.strictObject({ postId: v.idNumber }),
        handle: async ctx => ({ data: await setLike(ctx.member(), ctx.body.postId) })
    }),
    DELETE: spec({
        op: "clearLike",
        query: z.strictObject({ postId: v.idString }),
        handle: async ctx => ({ data: await clearLike(ctx.member(), ctx.query.postId) })
    })
})
