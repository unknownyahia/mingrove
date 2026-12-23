import { route, spec } from "@/lib/server/http/route"
import { parseUpload } from "@/lib/server/media/multipart"
import { uploadDigest, uploadImage } from "@/lib/server/media/service"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "uploadImage",
        rawBody: true,
        handle: async ctx => {
            const member = ctx.member()
            ctx.idempotency({}) // Refuse a missing or malformed key before reading the body.
            const upload = await parseUpload(ctx.req)
            const result = await uploadImage(member, upload, ctx.idempotency({ upload: uploadDigest(upload).toString("hex") }))
            return { status: result.status, data: result.data }
        }
    })
})
