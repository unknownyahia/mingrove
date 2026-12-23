import type { GetServerSideProps, GetServerSidePropsContext } from "next"
import { readCredentials } from "./auth/principal"
import { type AuthView, viewForCredentials } from "./auth/view"
import { log } from "./observability/logger"

// Server-side page guards (MINGROVE section 7): the same session and policy
// checks as the API, a no-store response and a safe local redirect.

export interface PageProps {
    auth: AuthView
}

type Access = "guest" | "any" | "member" | "restricted" | "staff" | "admin"

export function safeNext(value: unknown): string | null {
    if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null
    if (value.startsWith("/api/") || value.includes("\n")) return null
    return value
}

export function routeForView(view: AuthView): string {
    switch (view.state) {
        case "MEMBER":
            return "/"
        case "RESTRICTED":
            return "/account/status"
        case "CHALLENGE":
            return view.next === "VERIFY_EMAIL" ? "/auth/check-email" : view.next === "ENROLL_MFA" ? "/auth/mfa" : "/auth/challenge"
        default:
            return "/login"
    }
}

export async function loadAuthView(ctx: GetServerSidePropsContext): Promise<AuthView> {
    try {
        return await viewForCredentials(await readCredentials(ctx.req, ctx.res))
    } catch (error) {
        log.error("page session read failed", { error })
        throw error
    }
}

export function guard<P extends object = object>(access: Access, load?: (view: AuthView, ctx: GetServerSidePropsContext) => Promise<P | { notFound: true }>): GetServerSideProps<PageProps & P> {
    return async ctx => {
        ctx.res.setHeader("Cache-Control", "private, no-store")
        const view = await loadAuthView(ctx)
        const here = ctx.resolvedUrl
        const toLogin = { redirect: { destination: `/login?next=${encodeURIComponent(here)}`, permanent: false } } as const
        if (access === "guest" && view.state === "MEMBER") {
            return { redirect: { destination: safeNext(ctx.query.next) ?? "/", permanent: false } }
        }
        if (access === "member" || access === "staff" || access === "admin") {
            if (view.state === "ANONYMOUS") return toLogin
            if (view.state !== "MEMBER") return { redirect: { destination: routeForView(view), permanent: false } }
            const role = view.account.role
            if (access === "staff" && role === "MEMBER") return { notFound: true }
            if (access === "admin" && role !== "ADMIN") return { notFound: true }
        }
        if (access === "restricted" && view.state !== "RESTRICTED" && view.state !== "MEMBER") {
            return view.state === "ANONYMOUS" ? toLogin : { redirect: { destination: routeForView(view), permanent: false } }
        }
        const extra = load ? await load(view, ctx) : ({} as P)
        if ("notFound" in extra) return { notFound: true }
        return { props: { auth: view, ...(extra as P) } }
    }
}
