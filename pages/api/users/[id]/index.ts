import { z } from "zod"
import { route, spec } from "@/lib/server/http/route"
import { getMember, updateOwnProfile } from "@/lib/server/members/service"
import * as v from "@/lib/server/validation"

export const config = { api: { bodyParser: false } }

const ProfileUpdate = z.strictObject({
    expectedUpdatedAt: v.instant,
    username: v.handle.optional(),
    displayName: v.displayName.optional(),
    bio: v.bio.optional(),
    avatarAssetId: v.uuid.nullable().optional()
}).refine(value => value.username !== undefined || value.displayName !== undefined || value.bio !== undefined || value.avatarAssetId !== undefined, {
    message: "Change at least one field.",
    path: ["body"]
})

export default route({
    GET: spec({
        op: "getMember",
        params: v.idParams,
        handle: async ctx => ({ data: await getMember(ctx.member(), ctx.params.id) })
    }),
    PUT: spec({
        op: "updateOwnProfile",
        params: v.idParams,
        body: ProfileUpdate,
        handle: async ctx => ({ data: await updateOwnProfile(ctx.member(), ctx.params.id, ctx.body) })
    })
})
