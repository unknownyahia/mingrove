import { Download, LockKeyhole, ShieldCheck } from "lucide-react"
import Head from "next/head"
import type { ReactNode } from "react"
import { Brand } from "./Logo"

// Signed-out pages: the brand panel beside a focused form (the design's
// "Sign in" board), or a full-width page for authenticator setup.

const POINTS: Array<[ReactNode, string]> = [
    [<LockKeyhole key="lock" aria-hidden />, "Every account signs in with two-step verification"],
    [<ShieldCheck key="shield" aria-hidden />, "Moderators review every report"],
    [<Download key="download" aria-hidden />, "Export or delete your data whenever you like"]
]

function RootArt() {
    return (
        <svg className="auth-art" viewBox="0 0 720 240" aria-hidden focusable="false" preserveAspectRatio="xMidYMax meet">
            <g fill="none" strokeLinecap="round">
                <g stroke="#1F4A3C" strokeWidth="16"><path d="M-40 250c40-120 130-170 220-170s180 50 220 170" /><path d="M320 250c40-120 130-170 220-170s180 50 220 170" /></g>
                <g stroke="#2A5E4C" strokeWidth="12"><path d="M60 250c30-84 90-118 150-118s120 34 150 118" /><path d="M420 250c30-84 90-118 150-118s120 34 150 118" /></g>
                <g stroke="#3F7D66" strokeWidth="8"><path d="M150 250c20-50 60-70 100-70s80 20 100 70" /><path d="M510 250c20-50 60-70 100-70s80 20 100 70" /></g>
            </g>
            <g transform="translate(296 128) scale(4)">
                <path fill="#8ED4B5" d="M16 3c-4.7 0-8.5 3.4-8.5 7.6 0 3.2 2.1 5.9 5.1 7.1L12.3 23h2.2l.6-4.2c.3 0 .6.1.9.1s.6 0 .9-.1l.6 4.2h2.2l-.3-5.3c3-1.2 5.1-3.9 5.1-7.1C24.5 6.4 20.7 3 16 3z" />
                <path fill="none" stroke="#8ED4B5" strokeWidth="2" strokeLinecap="round" d="M13.4 23c-2.4 0-4.6 1.2-6 3.4M18.6 23c2.4 0 4.6 1.2 6 3.4M16 23v5" />
            </g>
        </svg>
    )
}

export function AuthLayout({ title, heading, lede, children, footer, after, wide = false, headerEnd }: {
    title: string
    heading?: string
    lede?: ReactNode
    children: ReactNode
    footer?: ReactNode
    after?: ReactNode
    wide?: boolean
    headerEnd?: ReactNode
}) {
    const head = <Head><title>{`${title} · Mingrove`}</title><meta name="referrer" content="no-referrer" /></Head>
    if (wide) {
        return (
            <>
                {head}
                <div className="auth-wide">
                    <header><Brand href="/login" />{headerEnd}</header>
                    <main id="main"><div className="auth-body">{children}</div></main>
                </div>
            </>
        )
    }
    return (
        <>
            {head}
            <div className="auth-shell">
                <aside className="auth-brand" aria-label="About Mingrove">
                    <Brand href="/login" />
                    <div>
                        <p className="headline">A quieter place to share what&apos;s growing.</p>
                        <p className="lede">A small social network for friends, classmates and the people you actually know.</p>
                    </div>
                    <ul className="auth-points">
                        {POINTS.map(([icon, text]) => <li key={text}><span className="icon-tile">{icon}</span>{text}</li>)}
                    </ul>
                    <RootArt />
                </aside>
                <main className="auth-page" id="main">
                    <div className="auth-card">
                        <div className="auth-heading">
                            <h1>{heading ?? title}</h1>
                            {lede && <p>{lede}</p>}
                        </div>
                        <div className="stack">{children}</div>
                        {after}
                        {footer && <div className="auth-footer">{footer}</div>}
                    </div>
                </main>
            </div>
        </>
    )
}
