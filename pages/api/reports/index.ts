import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { createReport } from "@/lib/server/moderation/reports"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export const REPORT_REASONS = ["HARASSMENT", "SPAM", "HATE_OR_ABUSE", "INAPPROPRIATE_CONTENT", "IMPERSONATION", "OTHER"] as const

export default route({
    POST: spec({
        op: "createReport",
        body: z.strictObject({
            targetKind: z.enum(["USER", "POST", "COMMENT"]),
            targetId: v.idNumber,
            reason: z.enum(REPORT_REASONS),
            explanation: v.text({ min: 0, max: 500, multiline: true }).optional(),
            blockTarget: z.boolean().optional()
        }),
        handle: async ctx => {
            const result = await createReport(ctx.member(), ctx.body)
            return { status: result.status, data: result.data }
        }
    })
})
