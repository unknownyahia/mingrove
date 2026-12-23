import Link from "next/link"
import { useRouter } from "next/router"

const LINKS = [
    ["/account/settings", "Profile and notifications"],
    ["/account/security", "Security"],
    ["/account/privacy", "Privacy and data"],
    ["/account/safety", "Blocked and muted"]
] as const

export function AccountNav() {
    const router = useRouter()
    return (
        <nav className="tabs pills" aria-label="Settings sections">
            {LINKS.map(([href, label]) => (
                <Link key={href} className="tab" href={href} aria-current={router.pathname === href ? "page" : undefined}>{label}</Link>
            ))}
        </nav>
    )
}
