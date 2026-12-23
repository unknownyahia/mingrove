import { useQuery, useQueryClient } from "@tanstack/react-query"
import { BarChart3, Bell, Bookmark, Compass, House, LogOut, Monitor, Moon, PenLine, Plus, Search, Settings, ShieldCheck, Sun, User } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/router"
import { type MouseEvent, type ReactNode, useEffect } from "react"
import { setTheme, type Theme, useTheme } from "@/lib/client/external"
import { api } from "@/lib/client/api"
import { useMember, useSession } from "@/lib/client/session"
import { Brand, LogoMark } from "./Logo"
import { Rail } from "./People"
import { Avatar } from "./ui"

// AppShell (MINGROVE section 7, "Responsive shell"): skip link, landmarks,
// desktop and tablet navigation, mobile top bar and bottom navigation.

const THEME_LABEL: Record<Theme, string> = { system: "Theme: system", light: "Theme: light", dark: "Theme: dark" }
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon }

// Icon button in the sidebar that cycles system → light → dark.
export function ThemeToggle() {
    const theme = useTheme()
    const next: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" }
    const Icon = THEME_ICON[theme]
    return (
        <button type="button" className="icon-button" aria-label={`${THEME_LABEL[theme]}. Change theme`} title={THEME_LABEL[theme]} onClick={() => setTheme(next[theme])}>
            <Icon aria-hidden />
        </button>
    )
}

// The same choice as a segmented control, for Settings.
export function ThemePicker() {
    const theme = useTheme()
    const options: Array<[Theme, string]> = [["system", "System"], ["light", "Light"], ["dark", "Dark"]]
    return (
        <div className="tabs segmented" role="group" aria-label="Theme">
            {options.map(([value, label]) => {
                const Icon = THEME_ICON[value]
                return (
                    <button key={value} type="button" className="tab" aria-pressed={theme === value} onClick={() => setTheme(value)}>
                        <Icon aria-hidden size={16} />{label}
                    </button>
                )
            })}
        </div>
    )
}

function useUnreadNotifications(enabled: boolean) {
    const queryClient = useQueryClient()
    const query = useQuery({
        queryKey: ["notifications", "unread-count"],
        queryFn: async () => (await api.get<{ unreadCount: number }>("/api/notifications?filter=unread&limit=1")).unreadCount,
        enabled,
        refetchInterval: 60_000
    })
    useEffect(() => {
        if (!enabled || typeof EventSource === "undefined") return
        const source = new EventSource("/api/notifications/stream")
        const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["notifications"] })
        source.addEventListener("ready", invalidate)
        source.addEventListener("inbox.changed", invalidate)
        return () => source.close()
    }, [enabled, queryClient])
    return query.data ?? 0
}

// "New post" focuses the composer when it's on the page; otherwise the link
// opens Home, where the composer focuses itself for #compose.
function focusComposer(event: MouseEvent) {
    const box = document.querySelector<HTMLTextAreaElement>("#compose textarea")
    if (!box) return
    event.preventDefault()
    box.scrollIntoView({ block: "center" })
    box.focus({ preventScroll: true })
}

function Badge({ count }: { count?: number }) {
    if (!count) return null
    return <><span className="nav-badge" aria-hidden>{count > 99 ? "99+" : count}</span><span className="visually-hidden">, {count} unread</span></>
}

interface NavItem {
    href: string
    label: string
    icon: ReactNode
    badge?: number
    match?: (path: string) => boolean
}

export function AppShell({ children, title, rail = true, wide = false }: { children: ReactNode; title: string; rail?: boolean; wide?: boolean }) {
    const router = useRouter()
    const account = useMember()
    const { signOut } = useSession()
    const unread = useUnreadNotifications(Boolean(account))
    const staff = account?.role === "MODERATOR" || account?.role === "ADMIN"
    const profileHref = account ? `/profile/${account.id}` : "/profile"
    const items: NavItem[] = [
        { href: "/", label: "Home", icon: <House aria-hidden />, match: path => path === "/" },
        { href: "/users", label: "Discover", icon: <Compass aria-hidden /> },
        { href: "/search", label: "Search", icon: <Search aria-hidden /> },
        { href: "/notifications", label: "Notifications", icon: <Bell aria-hidden />, badge: unread },
        { href: "/bookmarks", label: "Saved", icon: <Bookmark aria-hidden /> },
        { href: profileHref, label: "Profile", icon: <User aria-hidden />, match: path => path === profileHref },
        { href: "/stats", label: "Statistics", icon: <BarChart3 aria-hidden /> },
        { href: "/account/settings", label: "Settings", icon: <Settings aria-hidden />, match: path => path.startsWith("/account") }
    ]
    if (staff) items.push({ href: "/admin", label: "Staff", icon: <ShieldCheck aria-hidden />, match: path => path.startsWith("/admin") })
    const path = router.asPath.split(/[?#]/)[0]
    const isCurrent = (item: NavItem) => (item.match ? item.match(path) : path.startsWith(item.href))
    // "Notifications" doesn't fit five across a phone, so the bottom bar says Inbox.
    const mobile = [items[0], items[1], null, { ...items[3], label: "Inbox" }, items[5]]
    return (
        <>
            <a className="skip-link" href="#main">Skip to content</a>
            <header className="mobile-bar">
                <Link className="brand" href="/"><LogoMark /><span>Mingrove</span></Link>
                <div className="actions">
                    <Link className="icon-button tile" href="/search" aria-label="Search"><Search aria-hidden /></Link>
                    <button type="button" className="icon-button tile" onClick={() => void signOut()} aria-label="Sign out" title="Sign out">
                        <LogOut aria-hidden />
                    </button>
                </div>
            </header>
            <div className={`shell ${rail ? "" : "no-rail"}`}>
                <nav className="shell-nav" aria-label="Main">
                    <Brand />
                    <div className="nav-links">
                        {items.map(item => (
                            <Link key={item.href} href={item.href} className="nav-link" aria-current={isCurrent(item) ? "page" : undefined} title={item.label}>
                                {item.icon}
                                <span className="label">{item.label}</span>
                                <Badge count={item.badge} />
                            </Link>
                        ))}
                    </div>
                    <Link className="button nav-compose" href="/#compose" onClick={focusComposer} title="New post">
                        <PenLine aria-hidden /><span className="label">New post</span>
                    </Link>
                    <div className="nav-footer">
                        {account && (
                            <Link className="account-chip" href={profileHref} title={`${account.displayName} (@${account.username})`}>
                                <Avatar name={account.displayName} src={account.profile.avatar?.smallUrl} size="small" self />
                                <span className="who"><strong dir="auto">{account.displayName}</strong><span>@{account.username}</span></span>
                            </Link>
                        )}
                        <ThemeToggle />
                        <button type="button" className="icon-button" onClick={() => void signOut()} aria-label="Sign out" title="Sign out">
                            <LogOut aria-hidden />
                        </button>
                    </div>
                </nav>
                <main id="main" className={`shell-main ${wide ? "wide" : ""}`} tabIndex={-1} aria-label={title}>
                    <div className="main-inner">{children}</div>
                </main>
                {rail && (
                    <aside className="shell-rail" aria-label="Suggestions">
                        <Rail />
                    </aside>
                )}
            </div>
            <nav className="bottom-nav" aria-label="Main">
                {mobile.map(item => item ? (
                    <Link key={item.href} href={item.href} aria-current={isCurrent(item) ? "page" : undefined}>
                        {item.icon}
                        {item.label}
                        <Badge count={item.badge} />
                    </Link>
                ) : (
                    <Link key="compose" href="/#compose" className="compose" onClick={focusComposer}>
                        <span className="compose-pill" aria-hidden><Plus /></span>
                        Post
                    </Link>
                ))}
            </nav>
        </>
    )
}
