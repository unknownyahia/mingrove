import { z } from "zod"
import { ALL_FEATURE_KEYS, type FeatureKey } from "@/lib/server/config"
import { route, spec } from "@/lib/server/http/route"
import { changeFeatureControl, listFeatureControls } from "@/lib/server/moderation/admin"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "listFeatureControls",
        handle: async ctx => {
            ctx.member()
            return { data: await listFeatureControls() }
        }
    }),
    PATCH: spec({
        op: "changeFeatureControl",
        body: z.strictObject({
            key: z.enum(ALL_FEATURE_KEYS as [FeatureKey, ...FeatureKey[]]),
            enabled: z.boolean(),
            expectedVersion: z.number().int().min(1),
            reason: v.text({ min: 1, max: 300, multiline: true })
        }),
        handle: async ctx => ({ data: await changeFeatureControl(ctx.member(), ctx.body) })
    })
})
