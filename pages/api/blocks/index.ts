import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { clearBlock, setBlock, listBlocks } from "@/lib/server/social/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "listBlocks",
        query: v.pageQuery,
        handle: async ctx => {
            const page = await listBlocks(ctx.member(), ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    }),
    POST: spec({
        op: "setBlock",
        body: z.strictObject({ targetId: v.idNumber }),
        handle: async ctx => ({ data: await setBlock(ctx.member(), ctx.body.targetId) })
    }),
    DELETE: spec({
        op: "clearBlock",
        query: z.strictObject({ targetId: v.idString }),
        handle: async ctx => ({ data: await clearBlock(ctx.member(), ctx.query.targetId) })
    })
})
