import { z } from "zod"
import { notifyFactorLimit } from "@/lib/server/auth/hooks"
import { confirmMfaEnrollment } from "@/lib/server/auth/service"
import { AppError } from "@/lib/server/errors"
import { route, spec } from "@/lib/server/http/route"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "confirmMfaEnrollment",
        body: z.strictObject({ enrollmentId: v.uuid, code: v.totpCode }),
        onRateFailure: notifyFactorLimit,
        handle: async ctx => {
            const principal = ctx.principal
            if (principal.kind === "anonymous") throw new AppError("AUTH_REQUIRED")
            return { data: await confirmMfaEnrollment(principal, ctx.body, { res: ctx.res, userAgent: ctx.userAgent }) }
        }
    })
})
