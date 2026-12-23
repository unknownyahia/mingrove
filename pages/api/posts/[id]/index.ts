import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { deletePost, editPost, getPost } from "@/lib/server/posts/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "getPost",
        params: v.idParams,
        handle: async ctx => ({ data: await getPost(ctx.member(), ctx.params.id) })
    }),
    DELETE: spec({
        op: "deletePost",
        params: v.idParams,
        handle: async ctx => ({ data: await deletePost(ctx.member(), ctx.params.id) })
    }),
    PATCH: spec({
        op: "editPost",
        params: v.idParams,
        body: z.strictObject({
            expectedVersion: z.number().int().min(1),
            content: v.postContent,
            imageAssetId: v.uuid.nullable().optional(),
            imageAltText: v.altText.optional()
        }),
        handle: async ctx => ({ data: await editPost(ctx.member(), ctx.params.id, ctx.body) })
    })
})
