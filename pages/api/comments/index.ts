import { z } from "zod"
import { createComment } from "@/lib/server/comments/service"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "createComment",
        body: z.strictObject({ postId: v.idNumber, content: v.commentContent }),
        handle: async ctx => {
            const result = await createComment(ctx.member(), ctx.body, ctx.idempotency())
            return { status: result.status, data: result.data }
        }
    })
})
