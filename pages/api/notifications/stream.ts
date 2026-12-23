import { cookieNames, parseCookies } from "@/lib/server/auth/cookies"
import { route, spec, STREAMED } from "@/lib/server/http/route"
import { openStream } from "@/lib/server/notifications/stream"

// Streaming response: Next must not wait for a body or buffer it.
export const config = { api: { bodyParser: false, responseLimit: false } }

export default route({
    GET: spec({
        op: "notificationStream",
        handle: async ctx => {
            const member = ctx.member()
            const token = parseCookies(ctx.req)[cookieNames().session]
            await openStream(ctx.req, ctx.res, member, token)
            return STREAMED
        }
    })
})
