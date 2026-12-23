import type { IncomingMessage, ServerResponse } from "node:http"
import { AppError } from "../errors"
import type { AccessRule } from "./access"
import { clearChallengeCookie, clearSessionCookie, cookieNames, parseCookies } from "./cookies"
import { csrfTokenFor, verifyCsrf } from "./csrf"
import {
    type ChallengePurpose, type ChallengeRecord, lookupChallenge, lookupSession, type SessionRecord, SESSION_POLICY
} from "./sessions"

// Principal resolution for the API wrapper (MINGROVE section 4 and section 5,
// "Endpoint specification"). Every protected request re-reads the session or
// challenge from the database; nothing about identity comes from the client.

export type PrincipalUser = SessionRecord["user"]

export interface MemberPrincipal {
    kind: "member"
    sessionId: string
    user: PrincipalUser
    authenticatedAt: Date
    expiresAt: Date
    absoluteExpiresAt: Date
    fresh: boolean
    csrfToken: string
    now: Date
}

export interface ChallengePrincipal {
    kind: "challenge"
    challengeId: string
    purpose: ChallengePurpose
    user: PrincipalUser
    linkedSessionId: string | null
    factorVerified: boolean
    failedAttempts: number
    expiresAt: Date
    csrfToken: string
    now: Date
}

export type Principal = { kind: "anonymous" } | MemberPrincipal | ChallengePrincipal

export interface Credentials {
    member: MemberPrincipal | null
    memberState: "none" | "valid" | "restricted" | "expired"
    challenge: ChallengePrincipal | null
    challengeState: "none" | "valid" | "expired"
    sessionToken: string | null
    challengeToken: string | null
}

const RESTRICTED_PURPOSES: ChallengePurpose[] = ["PRIVACY_ACCESS", "REACTIVATE", "CANCEL_DELETION"]

export async function readCredentials(req: Pick<IncomingMessage, "headers">, res: ServerResponse): Promise<Credentials> {
    const cookies = parseCookies(req)
    const names = cookieNames()
    const sessionToken = cookies[names.session] || null
    const challengeToken = cookies[names.challenge] || null
    const credentials: Credentials = {
        member: null, memberState: "none", challenge: null, challengeState: "none", sessionToken, challengeToken
    }
    if (sessionToken) {
        const lookup = await lookupSession(sessionToken)
        if (lookup.status === "expired") {
            credentials.memberState = "expired"
            clearSessionCookie(res)
        } else {
            credentials.memberState = lookup.status
            const session = lookup.session
            credentials.member = {
                kind: "member",
                sessionId: session.id,
                user: session.user,
                authenticatedAt: session.authenticatedAt,
                expiresAt: lookup.status === "valid" ? lookup.expiresAt : session.idleExpiresAt,
                absoluteExpiresAt: session.absoluteExpiresAt,
                fresh: lookup.now.getTime() - session.authenticatedAt.getTime() <= SESSION_POLICY.freshMs,
                csrfToken: csrfTokenFor("session", sessionToken),
                now: lookup.now
            }
        }
    }
    if (challengeToken) {
        const lookup = await lookupChallenge(challengeToken)
        if (lookup.status === "expired") {
            credentials.challengeState = "expired"
            clearChallengeCookie(res)
        } else {
            credentials.challengeState = "valid"
            credentials.challenge = toChallengePrincipal(lookup.challenge, challengeToken, lookup.now)
        }
    }
    return credentials
}

function toChallengePrincipal(record: ChallengeRecord, token: string, now: Date): ChallengePrincipal {
    return {
        kind: "challenge",
        challengeId: record.id,
        purpose: record.purpose,
        user: record.user,
        linkedSessionId: record.linkedSessionId,
        factorVerified: record.factorVerifiedAt !== null,
        failedAttempts: record.failedAttempts,
        expiresAt: record.expiresAt,
        csrfToken: csrfTokenFor("challenge", token),
        now
    }
}

interface AuthorizeOptions {
    csrfRequired: boolean
    presentedCsrf: string | undefined
}

function checkCsrf(binding: "session" | "challenge", token: string | null, options: AuthorizeOptions) {
    if (!options.csrfRequired) return
    if (!token || !verifyCsrf(binding, token, options.presentedCsrf)) throw new AppError("CSRF_INVALID")
}

function challengeMatches(challenge: ChallengePrincipal | null, purposes: ChallengePurpose[], factorVerified: boolean | null) {
    if (!challenge || !purposes.includes(challenge.purpose)) return false
    if (factorVerified === true && !challenge.factorVerified) return false
    if (factorVerified === false && challenge.factorVerified) return false
    // A REAUTH challenge belongs to a member session; it is never a standalone principal
    // unless that session is still the one presented.
    return true
}

export function authorize(rule: AccessRule, credentials: Credentials, options: AuthorizeOptions): Principal {
    switch (rule.type) {
        case "public":
            return { kind: "anonymous" }

        case "any": {
            if (credentials.member && credentials.memberState === "valid") {
                checkCsrf("session", credentials.sessionToken, options)
                return credentials.member
            }
            if (credentials.challenge) {
                checkCsrf("challenge", credentials.challengeToken, options)
                return credentials.challenge
            }
            return { kind: "anonymous" }
        }

        case "member": {
            const member = requireMember(credentials)
            checkCsrf("session", credentials.sessionToken, options)
            if (rule.roles && !rule.roles.includes(member.user.role)) throw new AppError("FORBIDDEN")
            if (rule.fresh && !member.fresh) throw new AppError("REAUTH_REQUIRED")
            return member
        }

        case "challenge": {
            const challenge = credentials.challenge
            if (!challenge) {
                throw new AppError(credentials.challengeState === "expired" ? "SESSION_EXPIRED" : "AUTH_REQUIRED")
            }
            if (!challengeMatches(challenge, rule.purposes, rule.factorVerified)) throw new AppError("AUTH_REQUIRED")
            if (challenge.purpose === "REAUTH" && challenge.linkedSessionId !== credentials.member?.sessionId) {
                throw new AppError("AUTH_REQUIRED")
            }
            checkCsrf("challenge", credentials.challengeToken, options)
            return challenge
        }

        case "memberOrChallenge": {
            const member = credentials.memberState === "valid" ? credentials.member : null
            const challenge = credentials.challenge
            if (member) {
                if (!rule.member.fresh || member.fresh) {
                    checkCsrf("session", credentials.sessionToken, options)
                    return member
                }
            }
            if (challengeMatches(challenge, rule.challenge.purposes, rule.challenge.factorVerified) && challenge) {
                checkCsrf("challenge", credentials.challengeToken, options)
                return challenge
            }
            if (member) {
                checkCsrf("session", credentials.sessionToken, options)
                throw new AppError("REAUTH_REQUIRED")
            }
            if (challenge && rule.challenge.purposes.includes(challenge.purpose)) {
                // Right restricted context, second factor not verified yet.
                checkCsrf("challenge", credentials.challengeToken, options)
                throw new AppError("REAUTH_REQUIRED")
            }
            if (credentials.memberState === "restricted") throw new AppError("ACCOUNT_RESTRICTED")
            if (credentials.memberState === "expired" || credentials.challengeState === "expired") throw new AppError("SESSION_EXPIRED")
            throw new AppError("AUTH_REQUIRED")
        }
    }
}

function requireMember(credentials: Credentials): MemberPrincipal {
    if (credentials.memberState === "valid" && credentials.member) return credentials.member
    if (credentials.memberState === "restricted") throw new AppError("ACCOUNT_RESTRICTED")
    if (credentials.memberState === "expired") throw new AppError("SESSION_EXPIRED")
    if (credentials.challenge && RESTRICTED_PURPOSES.includes(credentials.challenge.purpose)) throw new AppError("ACCOUNT_RESTRICTED")
    throw new AppError("AUTH_REQUIRED")
}

export function isMember(principal: Principal): principal is MemberPrincipal {
    return principal.kind === "member"
}

export function isChallenge(principal: Principal): principal is ChallengePrincipal {
    return principal.kind === "challenge"
}
