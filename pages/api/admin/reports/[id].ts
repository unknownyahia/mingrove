import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { getReport, reviewReport } from "@/lib/server/moderation/reports"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "getReport",
        params: v.uuidParams,
        handle: async ctx => ({ data: await getReport(ctx.member(), ctx.params.id) })
    }),
    PATCH: spec({
        op: "reviewReport",
        params: v.uuidParams,
        body: z.strictObject({
            state: z.enum(["IN_REVIEW", "RESOLVED", "DISMISSED"]),
            resolutionNote: v.text({ min: 0, max: 300, multiline: true }).optional(),
            expectedUpdatedAt: v.instant
        }).superRefine((body, ctx) => {
            // Resolving or dismissing is a decision, so it carries its reason
            // (D-37). Taking a report into review decides nothing.
            if (body.state !== "IN_REVIEW" && !body.resolutionNote?.trim()) {
                ctx.addIssue({ code: "custom", path: ["resolutionNote"], message: "Say why you resolved or dismissed this report." })
            }
        }),
        handle: async ctx => ({ data: await reviewReport(ctx.member(), ctx.params.id, ctx.body) })
    })
})
