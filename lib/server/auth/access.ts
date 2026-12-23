import type { ChallengePurpose, Role } from "./sessions"

// The access vocabulary of the contract (MINGROVE section 5, "Endpoint
// specification"), parsed into rules the API wrapper enforces.

export type AccessRule =
    | { type: "public" }
    | { type: "any" }
    | { type: "member"; fresh: boolean; roles: Role[] | null }
    | { type: "challenge"; purposes: ChallengePurpose[]; factorVerified: boolean | null }
    | {
        type: "memberOrChallenge"
        member: { fresh: boolean }
        challenge: { purposes: ChallengePurpose[]; factorVerified: boolean | null }
    }

const STAFF: Role[] = ["MODERATOR", "ADMIN"]
const ADMIN: Role[] = ["ADMIN"]
const RESTRICTED_PRIVACY: ChallengePurpose[] = ["PRIVACY_ACCESS", "REACTIVATE", "CANCEL_DELETION"]
const FACTOR_PURPOSES: ChallengePurpose[] = ["LOGIN_MFA", "REAUTH", "PRIVACY_ACCESS", "REACTIVATE", "CANCEL_DELETION"]

const RULES: Record<string, AccessRule> = {
    "A": { type: "public" },
    "A + RECOVER_FACTOR token": { type: "public" },
    "Infrastructure": { type: "public" },
    "A/C/M": { type: "any" },
    "M/C/anonymous": { type: "any" },
    "M": { type: "member", fresh: false, roles: null },
    "M(owner)": { type: "member", fresh: false, roles: null },
    "M(asset visibility)": { type: "member", fresh: false, roles: null },
    "F": { type: "member", fresh: true, roles: null },
    "S": { type: "member", fresh: false, roles: STAFF },
    "S(fresh)": { type: "member", fresh: true, roles: STAFF },
    "S/D(fresh)": { type: "member", fresh: true, roles: STAFF },
    "D": { type: "member", fresh: false, roles: ADMIN },
    "D(fresh)": { type: "member", fresh: true, roles: ADMIN },
    "C": { type: "challenge", purposes: FACTOR_PURPOSES, factorVerified: false },
    "C(LOGIN_MFA)": { type: "challenge", purposes: ["LOGIN_MFA"], factorVerified: false },
    "C(REACTIVATE, factor verified)": { type: "challenge", purposes: ["REACTIVATE"], factorVerified: true },
    "C(CANCEL_DELETION, factor verified)": { type: "challenge", purposes: ["CANCEL_DELETION"], factorVerified: true },
    "C(ENROLL_MFA) or F": {
        type: "memberOrChallenge",
        member: { fresh: true },
        challenge: { purposes: ["ENROLL_MFA"], factorVerified: null }
    },
    "P": {
        type: "memberOrChallenge",
        member: { fresh: true },
        challenge: { purposes: RESTRICTED_PRIVACY, factorVerified: true }
    },
    "M or verified restricted owner": {
        type: "memberOrChallenge",
        member: { fresh: false },
        challenge: { purposes: RESTRICTED_PRIVACY, factorVerified: true }
    }
}

export function accessRule(access: string): AccessRule {
    const rule = RULES[access]
    if (!rule) throw new Error(`Unknown access code in the contract: ${access}`)
    return rule
}

export const KNOWN_ACCESS_CODES = Object.keys(RULES)
