import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "next/router"
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import type { AuthView } from "../server/auth/view"
import { api, ApiError, currentCsrfToken, onAuthError, setCsrfToken } from "./api"
import { ReauthDialog } from "../../components/ReauthDialog"

// SessionProvider (MINGROVE section 7): the verified AuthView from the server,
// the CSRF value in memory only, and the fresh-authentication flow.

interface SessionValue {
    view: AuthView
    setView: (view: AuthView) => void
    refresh: () => Promise<AuthView>
    signOut: () => Promise<void>
    // After the server ended the session (deactivation, deletion, signing out
    // everywhere): stop member requests, forget cached data and navigate.
    leave: (destination: string) => Promise<void>
    // Runs a sensitive action; on REAUTH_REQUIRED asks for the password and a
    // code, then retries once.
    requireFresh: <T>(action: () => Promise<T>) => Promise<T>
}

const SessionContext = createContext<SessionValue | null>(null)

function csrfOf(view: AuthView): string | null {
    return view.state === "ANONYMOUS" ? null : view.csrfToken
}

export function SessionProvider({ initial, children }: { initial: AuthView | undefined; children: ReactNode }) {
    const [view, setViewState] = useState<AuthView>(initial ?? { state: "ANONYMOUS" })
    const queryClient = useQueryClient()
    const router = useRouter()
    const pending = useRef<{ resolve: () => void; reject: (error: unknown) => void } | null>(null)
    const [reauthOpen, setReauthOpen] = useState(false)

    const viewRef = useRef(view)
    // True while leave() runs, so a late auth-error check can't send the
    // member somewhere else than leave's destination.
    const leaving = useRef(false)
    useEffect(() => {
        viewRef.current = view
    }, [view])

    const setView = useCallback((next: AuthView) => {
        setCsrfToken(csrfOf(next))
        const previousId = viewRef.current.state === "MEMBER" ? viewRef.current.account.id : null
        const nextId = next.state === "MEMBER" ? next.account.id : null
        // Account-specific caches never carry over to another member. Leaving
        // clears them after navigating away (see leave), so mounted member
        // queries don't refetch without a session.
        if (nextId !== null && previousId !== nextId) queryClient.clear()
        viewRef.current = next
        setViewState(next)
    }, [queryClient])

    if (typeof window !== "undefined") setCsrfToken(csrfOf(view))

    const refresh = useCallback(async () => {
        const next = await api.get<AuthView>("/api/auth/me")
        setView(next)
        return next
    }, [setView])

    // The server-rendered view is the initial state; confirm it once mounted
    // (for example after the page was restored from the back-forward cache).
    useEffect(() => {
        const controller = new AbortController()
        api.get<AuthView>("/api/auth/me", controller.signal).then(next => setView(next), () => undefined)
        return () => controller.abort()
    }, [setView])

    useEffect(() => onAuthError(async error => {
        // A request still in flight when the member left on purpose.
        if (leaving.current || viewRef.current.state === "ANONYMOUS") return
        if (error.code === "SESSION_EXPIRED" || error.code === "AUTH_REQUIRED") {
            const next = await refresh().catch(() => ({ state: "ANONYMOUS" }) as AuthView)
            // The server may have ended the session on purpose (deactivation,
            // deletion) and leave() started while the view was being checked.
            if (leaving.current) return
            if (next.state === "ANONYMOUS" && !router.pathname.startsWith("/login")) {
                void router.push(`/login?next=${encodeURIComponent(router.asPath)}`)
            }
        }
    }), [refresh, router])

    // Signing out in one tab signs out the others.
    useEffect(() => {
        const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("mingrove-session") : null
        if (channel) channel.onmessage = () => void refresh().catch(() => undefined)
        return () => channel?.close()
    }, [refresh])

    const leave = useCallback(async (destination: string) => {
        leaving.current = true
        try {
            await queryClient.cancelQueries()
            setView({ state: "ANONYMOUS" })
            if (typeof BroadcastChannel !== "undefined") new BroadcastChannel("mingrove-session").postMessage("signed-out")
            await router.push(destination)
            queryClient.clear()
        } finally {
            leaving.current = false
        }
    }, [queryClient, router, setView])

    const signOut = useCallback(async () => {
        const csrf = currentCsrfToken()
        // Stop member requests first (the anonymous view disables the inbox
        // stream and polling), then end the session on the server.
        await queryClient.cancelQueries()
        setView({ state: "ANONYMOUS" })
        try {
            await api.post("/api/auth/logout", {}, { csrf })
        } catch {
            // The session may already be gone; the browser state is cleared either way.
        }
        await leave("/login")
    }, [leave, queryClient, setView])

    const requireFresh = useCallback(async <T,>(action: () => Promise<T>): Promise<T> => {
        try {
            return await action()
        } catch (error) {
            if (!(error instanceof ApiError) || error.code !== "REAUTH_REQUIRED") throw error
            await new Promise<void>((resolve, reject) => {
                pending.current = { resolve, reject }
                setReauthOpen(true)
            })
            return action()
        }
    }, [])

    const value = useMemo(() => ({ view, setView, refresh, signOut, leave, requireFresh }), [view, setView, refresh, signOut, leave, requireFresh])
    return (
        <SessionContext.Provider value={value}>
            {children}
            {reauthOpen && (
                <ReauthDialog
                    onDone={next => {
                        setView(next)
                        setReauthOpen(false)
                        pending.current?.resolve()
                        pending.current = null
                    }}
                    onCancel={() => {
                        setReauthOpen(false)
                        pending.current?.reject(new ApiError(403, "REAUTH_REQUIRED", "Confirm it's you to continue.", undefined, undefined))
                        pending.current = null
                    }}
                />
            )}
        </SessionContext.Provider>
    )
}

export function useSession() {
    const value = useContext(SessionContext)
    if (!value) throw new Error("useSession outside SessionProvider")
    return value
}

export function useMember() {
    const { view } = useSession()
    return view.state === "MEMBER" ? view.account : null
}
