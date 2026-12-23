import { Prisma } from "./db/prisma"

// The shared visibility predicates (MINGROVE section 4, "Visibility and
// interaction functions") as SQL fragments. Every list, count, direct read,
// media read and notification uses these, before cursors and limits apply.
//
//   accountIsVisible(t): ACTIVE, CLEAR, verified email
//   pairIsAllowed(v, t): accountIsVisible(t) and no block in either direction
//   postIsVisible(v, p): VISIBLE and pairIsAllowed(v, author)
//   commentIsVisible(v, c): VISIBLE, postIsVisible(v, post) and pairIsAllowed(v, author)

type Sql = Prisma.Sql

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*(\."?[A-Za-z_][A-Za-z0-9_]*"?)?$/

function ref(expression: string): Sql {
    if (!IDENT.test(expression.replace(/"/g, ""))) throw new Error(`Unsafe SQL reference: ${expression}`)
    return Prisma.raw(expression)
}

// `alias` names a "User" row in the surrounding query.
export function accountVisible(alias: string): Sql {
    const a = ref(alias)
    return Prisma.sql`(${a}.lifecycle = 'ACTIVE' AND ${a}.moderation = 'CLEAR' AND ${a}."emailVerifiedAt" IS NOT NULL)`
}

// `otherId` is a SQL expression for the other member's ID.
export function noBlockBetween(viewerId: number, otherId: string): Sql {
    const other = ref(otherId)
    return Prisma.sql`NOT EXISTS (SELECT 1 FROM "Block" blk WHERE (blk."blockerId" = ${viewerId} AND blk."blockedId" = ${other})
        OR (blk."blockedId" = ${viewerId} AND blk."blockerId" = ${other}))`
}

export function pairAllowed(viewerId: number, userAlias: string): Sql {
    return Prisma.sql`(${accountVisible(userAlias)} AND ${noBlockBetween(viewerId, `${userAlias}.id`)})`
}

// `postAlias` names a "Post" row and `authorAlias` its joined author.
export function postVisible(viewerId: number, postAlias: string, authorAlias: string): Sql {
    return Prisma.sql`(${ref(postAlias)}.moderation = 'VISIBLE' AND ${pairAllowed(viewerId, authorAlias)})`
}

export function notMuted(viewerId: number, otherId: string): Sql {
    return Prisma.sql`NOT EXISTS (SELECT 1 FROM "Mute" mt WHERE mt."muterId" = ${viewerId} AND mt."mutedId" = ${ref(otherId)})`
}

export interface EligibilityFields {
    lifecycle: string
    moderation: string
    emailVerifiedAt: Date | null
}

export function isVisibleAccount(user: EligibilityFields | null | undefined): boolean {
    return Boolean(user && user.lifecycle === "ACTIVE" && user.moderation === "CLEAR" && user.emailVerifiedAt)
}
