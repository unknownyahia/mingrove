import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { moderateContent } from "@/lib/server/moderation/admin"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "moderateContent",
        body: z.strictObject({
            targetKind: z.enum(["POST", "COMMENT"]),
            targetId: v.idNumber,
            action: z.enum(["HIDE", "RESTORE"]),
            reason: v.text({ min: 1, max: 300, multiline: true }),
            reportId: v.uuid.optional()
        }),
        handle: async ctx => {
            const result = await moderateContent(ctx.member(), ctx.body, ctx.idempotency())
            return { status: result.status, data: result.data }
        }
    })
})
