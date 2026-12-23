import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { clearFollow, setFollow } from "@/lib/server/social/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({

    POST: spec({
        op: "setFollow",
        body: z.strictObject({ targetId: v.idNumber }),
        handle: async ctx => ({ data: await setFollow(ctx.member(), ctx.body.targetId) })
    }),
    DELETE: spec({
        op: "clearFollow",
        query: z.strictObject({ targetId: v.idString }),
        handle: async ctx => ({ data: await clearFollow(ctx.member(), ctx.query.targetId) })
    })
})
