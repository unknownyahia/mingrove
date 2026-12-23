import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { clearMute, setMute, listMutes } from "@/lib/server/social/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "listMutes",
        query: v.pageQuery,
        handle: async ctx => {
            const page = await listMutes(ctx.member(), ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    }),
    POST: spec({
        op: "setMute",
        body: z.strictObject({ targetId: v.idNumber }),
        handle: async ctx => ({ data: await setMute(ctx.member(), ctx.body.targetId) })
    }),
    DELETE: spec({
        op: "clearMute",
        query: z.strictObject({ targetId: v.idString }),
        handle: async ctx => ({ data: await clearMute(ctx.member(), ctx.query.targetId) })
    })
})
