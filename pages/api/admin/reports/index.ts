import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { listReports } from "@/lib/server/moderation/reports"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "listReports",
        query: z.strictObject({
            state: z.enum(["PENDING", "IN_REVIEW", "RESOLVED", "DISMISSED"]).optional(),
            targetKind: z.enum(["USER", "POST", "COMMENT"]).optional(),
            reason: z.enum(["HARASSMENT", "SPAM", "HATE_OR_ABUSE", "INAPPROPRIATE_CONTENT", "IMPERSONATION", "OTHER"]).optional(),
            cursor: v.cursor.optional(),
            limit: v.limit()
        }),
        handle: async ctx => {
            const page = await listReports(ctx.member(), ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    })
})
