import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { listAudit } from "@/lib/server/moderation/audit"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "listAudit",
        query: z.strictObject({ action: z.string().max(60).optional(), targetKind: z.string().max(40).optional(), cursor: v.cursor.optional(), limit: v.limit() }),
        handle: async ctx => {
            const page = await listAudit(ctx.member().user.identityKey, ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    })
})
