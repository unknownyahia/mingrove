import { listExports, requestExport } from "@/lib/server/account/service"
import { AppError } from "@/lib/server/errors"
import { route, spec } from "@/lib/server/http/route"
import { emptyBody, pageQuery } from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

function owner(principal: { kind: string }) {
    if (principal.kind === "anonymous") throw new AppError("AUTH_REQUIRED")
    return principal as Parameters<typeof requestExport>[0]
}

export default route({
    GET: spec({
        op: "listExports",
        query: pageQuery,
        handle: async ctx => {
            const page = await listExports(owner(ctx.principal), ctx.query)
            return { data: { items: page.items }, nextCursor: page.nextCursor }
        }
    }),
    POST: spec({
        op: "requestExport",
        body: emptyBody,
        // A verified restricted owner (no member session) is limited by the same counter.
        rateSubjects: { "export.member": ctx => (ctx.principal.kind === "anonymous" ? null : ctx.principal.user.identityKey) },
        handle: async ctx => {
            const result = await requestExport(owner(ctx.principal))
            return { status: result.status, data: result.data }
        }
    })
})
