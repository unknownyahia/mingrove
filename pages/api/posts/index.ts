import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { createPost, listPosts } from "@/lib/server/posts/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

const CreatePost = z.strictObject({
    content: v.postContent,
    imageAssetId: v.uuid.optional(),
    imageAltText: v.altText.optional()
}).refine(value => Boolean(value.imageAssetId) === Boolean(value.imageAltText), {
    message: "Add an image description with the image.",
    path: ["imageAltText"]
})

export default route({
    GET: spec({
        op: "listPosts",
        query: z.strictObject({
            scope: z.enum(["following", "profile", "latest"]),
            authorId: v.idString.optional(),
            media: z.enum(["any", "only"]).optional(),
            cursor: v.cursor.optional(),
            limit: v.limit()
        }),
        handle: async ctx => {
            const page = await listPosts(ctx.member(), ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    }),
    POST: spec({
        op: "createPost",
        body: CreatePost,
        handle: async ctx => {
            const result = await createPost(ctx.member(), ctx.body, ctx.idempotency())
            return { status: result.status, data: result.data }
        }
    })
})
