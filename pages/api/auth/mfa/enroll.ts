import { beginMfaEnrollment } from "@/lib/server/auth/service"
import { route, spec } from "@/lib/server/http/route"
import { emptyBody } from "@/lib/server/validation"
import { AppError } from "@/lib/server/errors"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "beginMfaEnrollment",
        body: emptyBody,
        handle: async ctx => {
            const principal = ctx.principal
            if (principal.kind === "anonymous") throw new AppError("AUTH_REQUIRED")
            return { data: await beginMfaEnrollment(principal) }
        }
    })
})
