import Link from "next/link"
import { useRouter } from "next/router"
import { useMember } from "@/lib/client/session"

export function AdminNav() {
    const router = useRouter()
    const account = useMember()
    const admin = account?.role === "ADMIN"
    const links: Array<[string, string]> = [["/admin/reports", "Reports"], ["/admin/users", "Accounts"]]
    if (admin) links.push(["/admin/audit", "Audit log"], ["/admin/invites", "Invitations"], ["/admin/controls", "Controls"], ["/admin/analytics", "Analytics"])
    return (
        <nav className="tabs pills" aria-label="Staff sections">
            {links.map(([href, label]) => (
                <Link key={href} className="tab" href={href} aria-current={router.pathname.startsWith(href) ? "page" : undefined}>{label}</Link>
            ))}
        </nav>
    )
}

export const REASON_LABEL: Record<string, string> = {
    HARASSMENT: "Harassment",
    SPAM: "Spam",
    HATE_OR_ABUSE: "Hate or abuse",
    INAPPROPRIATE_CONTENT: "Inappropriate content",
    IMPERSONATION: "Impersonation",
    OTHER: "Other"
}

export const STATE_LABEL: Record<string, string> = { PENDING: "Pending", IN_REVIEW: "In review", RESOLVED: "Resolved", DISMISSED: "Dismissed" }

// Badge tone for each report state.
export const STATE_TONE: Record<string, string> = { PENDING: "warn", IN_REVIEW: "good", RESOLVED: "", DISMISSED: "" }
