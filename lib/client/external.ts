import { useEffect, useSyncExternalStore } from "react"

// Browser-only values read without a setState-in-effect round trip. The
// server snapshot is used for the server render and hydration; React then
// re-renders with the client value.

const never = () => () => undefined

export function useHydrated(): boolean {
    return useSyncExternalStore(never, () => true, () => false)
}

const fragments = new Map<string, string | null>()

function readFragment(name: string): string | null {
    const key = `${window.location.pathname}#${name}`
    if (!fragments.has(key)) fragments.set(key, new URLSearchParams(window.location.hash.slice(1)).get(name))
    return fragments.get(key) ?? null
}

// A one-time value from the URL fragment (tokens are sent in the fragment so
// they never reach server logs or the Referer header). The fragment is then
// removed from the address bar.
export function useFragment(name: string): { value: string | null; ready: boolean } {
    const value = useSyncExternalStore(never, () => readFragment(name), () => null)
    const ready = useHydrated()
    useEffect(() => {
        if (value && window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search)
    }, [value])
    return { value, ready }
}

export function useTimeZone(): string {
    return useSyncExternalStore(never, () => {
        try {
            return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
        } catch {
            return "UTC"
        }
    }, () => "UTC")
}

// ------------------------------------------------------------------ theme

export type Theme = "system" | "light" | "dark"
const THEME_KEY = "mingrove-theme"
const themeListeners = new Set<() => void>()

function readTheme(): Theme {
    try {
        const stored = window.localStorage.getItem(THEME_KEY)
        return stored === "light" || stored === "dark" ? stored : "system"
    } catch {
        return "system"
    }
}

function subscribeTheme(listener: () => void) {
    themeListeners.add(listener)
    window.addEventListener("storage", listener)
    return () => {
        themeListeners.delete(listener)
        window.removeEventListener("storage", listener)
    }
}

export function setTheme(theme: Theme) {
    if (theme === "system") delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme
    try {
        window.localStorage.setItem(THEME_KEY, theme)
    } catch {
        // Storage can be unavailable; the choice then lasts for this page only.
    }
    themeListeners.forEach(listener => listener())
}

export function useTheme(): Theme {
    return useSyncExternalStore(subscribeTheme, readTheme, () => "system")
}
