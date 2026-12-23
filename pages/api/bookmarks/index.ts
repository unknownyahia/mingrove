import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { listBookmarks, removeBookmark, saveBookmark } from "@/lib/server/social/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    GET: spec({
        op: "listBookmarks",
        query: v.pageQuery,
        handle: async ctx => {
            const page = await listBookmarks(ctx.member(), ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    }),
    POST: spec({
        op: "saveBookmark",
        body: z.strictObject({ postId: v.idNumber }),
        handle: async ctx => ({ data: await saveBookmark(ctx.member(), ctx.body.postId) })
    }),
    DELETE: spec({
        op: "removeBookmark",
        query: z.strictObject({ postId: v.idString }),
        handle: async ctx => ({ data: await removeBookmark(ctx.member(), ctx.query.postId) })
    })
})
