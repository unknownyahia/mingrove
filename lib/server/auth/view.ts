import { db } from "../db/prisma"
import type { Tx } from "../db/transaction"
import { loadProfiles, type OwnProfile } from "../members/dto"
import type { Credentials } from "./principal"
import type { ChallengePurpose } from "./sessions"

// AuthView DTOs (MINGROVE section 5): the one place the browser learns its
// authentication state, CSRF value and allowed next step.

type Client = Tx | ReturnType<typeof db>

export interface OwnPrivacyStatus {
    lifecycle: "PENDING_EMAIL" | "PENDING_MFA" | "ACTIVE" | "DEACTIVATED" | "DELETION_PENDING"
    moderation: "CLEAR" | "SUSPENDED"
    deletionGraceEndsAt: string | null
}

export interface OwnAccount extends OwnPrivacyStatus {
    id: number
    username: string
    displayName: string
    email: string
    role: "MEMBER" | "MODERATOR" | "ADMIN"
    emailVerified: boolean
    mfaEnrolled: boolean
    profile: OwnProfile
    updatedAt: string
}

export interface PendingChallenge {
    next: "VERIFY_EMAIL" | "ENROLL_MFA" | "VERIFY_FACTOR"
    csrfToken: string
    expiresAt: string
}

export type AuthView =
    | { state: "ANONYMOUS" }
    | ({ state: "CHALLENGE" } & PendingChallenge)
    | { state: "RESTRICTED"; next: "REACTIVATE" | "CANCEL_DELETION" | "PRIVACY_STATUS"; accountStatus: OwnPrivacyStatus; csrfToken: string; expiresAt: string }
    | { state: "MEMBER"; account: OwnAccount; csrfToken: string; expiresAt: string; authenticatedAt: string; pendingReauth?: PendingChallenge }

export const ANONYMOUS: AuthView = { state: "ANONYMOUS" }

export async function privacyStatus(client: Client, userId: number): Promise<OwnPrivacyStatus> {
    const user = await client.user.findUniqueOrThrow({ where: { id: userId }, select: { lifecycle: true, moderation: true } })
    const deletion = user.lifecycle === "DELETION_PENDING"
        ? await client.accountDeletion.findFirst({ where: { userId, state: "REQUESTED" }, select: { graceEndsAt: true }, orderBy: { requestedAt: "desc" } })
        : null
    return { lifecycle: user.lifecycle, moderation: user.moderation, deletionGraceEndsAt: deletion?.graceEndsAt.toISOString() ?? null }
}

export async function ownAccount(client: Client, userId: number): Promise<OwnAccount> {
    const user = await client.user.findUniqueOrThrow({
        where: { id: userId },
        select: { id: true, username: true, displayName: true, email: true, role: true, emailVerifiedAt: true, updatedAt: true }
    })
    const [status, enrollment, profiles] = await Promise.all([
        privacyStatus(client, userId),
        client.mfaEnrollment.findFirst({ where: { userId, state: "ACTIVE" }, select: { id: true } }),
        loadProfiles(client, userId, [userId])
    ])
    return {
        ...status,
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        email: user.email,
        role: user.role,
        emailVerified: user.emailVerifiedAt !== null,
        mfaEnrolled: enrollment !== null,
        profile: profiles.get(userId)!,
        updatedAt: user.updatedAt.toISOString()
    }
}

export interface ChallengeState {
    userId: number
    purpose: ChallengePurpose
    factorVerified: boolean
    expiresAt: Date
    csrfToken: string
}

const RESTRICTED_NEXT = {
    REACTIVATE: "REACTIVATE",
    CANCEL_DELETION: "CANCEL_DELETION",
    PRIVACY_ACCESS: "PRIVACY_STATUS"
} as const

export async function challengeView(client: Client, state: ChallengeState): Promise<AuthView> {
    const expiresAt = state.expiresAt.toISOString()
    switch (state.purpose) {
        case "EMAIL_PENDING":
            return { state: "CHALLENGE", next: "VERIFY_EMAIL", csrfToken: state.csrfToken, expiresAt }
        case "ENROLL_MFA":
            return { state: "CHALLENGE", next: "ENROLL_MFA", csrfToken: state.csrfToken, expiresAt }
        case "LOGIN_MFA":
        case "REAUTH":
            return { state: "CHALLENGE", next: "VERIFY_FACTOR", csrfToken: state.csrfToken, expiresAt }
        case "PRIVACY_ACCESS":
        case "REACTIVATE":
        case "CANCEL_DELETION":
            if (!state.factorVerified) return { state: "CHALLENGE", next: "VERIFY_FACTOR", csrfToken: state.csrfToken, expiresAt }
            return {
                state: "RESTRICTED",
                next: RESTRICTED_NEXT[state.purpose],
                accountStatus: await privacyStatus(client, state.userId),
                csrfToken: state.csrfToken,
                expiresAt
            }
    }
}

export interface MemberState {
    userId: number
    csrfToken: string
    expiresAt: Date
    authenticatedAt: Date
    pendingReauth?: { csrfToken: string; expiresAt: Date } | null
}

export async function memberView(client: Client, state: MemberState): Promise<AuthView> {
    const view: AuthView = {
        state: "MEMBER",
        account: await ownAccount(client, state.userId),
        csrfToken: state.csrfToken,
        expiresAt: state.expiresAt.toISOString(),
        authenticatedAt: state.authenticatedAt.toISOString()
    }
    if (state.pendingReauth) {
        view.pendingReauth = { next: "VERIFY_FACTOR", csrfToken: state.pendingReauth.csrfToken, expiresAt: state.pendingReauth.expiresAt.toISOString() }
    }
    return view
}

// GET /api/auth/me
export async function viewForCredentials(credentials: Credentials): Promise<AuthView> {
    const member = credentials.memberState === "valid" ? credentials.member : null
    const challenge = credentials.challenge
    if (member) {
        const reauth = challenge && challenge.purpose === "REAUTH" && challenge.linkedSessionId === member.sessionId
            ? { csrfToken: challenge.csrfToken, expiresAt: challenge.expiresAt }
            : null
        return memberView(db(), {
            userId: member.user.id,
            csrfToken: member.csrfToken,
            expiresAt: member.expiresAt,
            authenticatedAt: member.authenticatedAt,
            pendingReauth: reauth
        })
    }
    if (challenge && challenge.purpose !== "REAUTH") {
        return challengeView(db(), {
            userId: challenge.user.id,
            purpose: challenge.purpose,
            factorVerified: challenge.factorVerified,
            expiresAt: challenge.expiresAt,
            csrfToken: challenge.csrfToken
        })
    }
    return ANONYMOUS
}
