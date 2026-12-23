// The Mingrove mark: a canopy over a trunk with two arched roots.
export function LogoMark({ size = 32 }: { size?: number }) {
    return (
        <svg className="logo-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden focusable="false">
            <path fill="currentColor" d="M16 3c-4.7 0-8.5 3.4-8.5 7.6 0 3.2 2.1 5.9 5.1 7.1L12.3 23h2.2l.6-4.2c.3 0 .6.1.9.1s.6 0 .9-.1l.6 4.2h2.2l-.3-5.3c3-1.2 5.1-3.9 5.1-7.1C24.5 6.4 20.7 3 16 3z" />
            <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M13.4 23c-2.4 0-4.6 1.2-6 3.4M18.6 23c2.4 0 4.6 1.2 6 3.4M16 23v5" />
        </svg>
    )
}

export function Brand({ href = "/" }: { href?: string }) {
    return (
        <a className="brand" href={href}>
            <LogoMark />
            <span>Mingrove</span>
        </a>
    )
}
