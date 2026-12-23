import { z } from "zod"
import { deactivateAccount } from "@/lib/server/account/service"
import { route, spec } from "@/lib/server/http/route"

export const config = { api: { bodyParser: false } }

export default route({
    POST: spec({
        op: "deactivateAccount",
        body: z.strictObject({ confirm: z.literal("DEACTIVATE") }),
        handle: async ctx => ({ data: await deactivateAccount(ctx.member(), ctx.res) })
    })
})
