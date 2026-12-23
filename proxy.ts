import { type NextRequest, NextResponse } from "next/server"

// Per-request CSP nonce and document security headers (MINGROVE section 4,
// "Browser security, transport and response headers"). API routes set their
// own headers in the API wrapper.
export function proxy(request: NextRequest) {
    // Pages answer GET and HEAD only; other methods never reach rendering.
    if (request.method !== "GET" && request.method !== "HEAD") {
        return new NextResponse(null, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } })
    }
    const nonce = Buffer.from(crypto.randomUUID()).toString("base64")
    const development = process.env.NODE_ENV === "development"
    const https = (process.env.APP_URL ?? "").startsWith("https://")
    const csp = [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
        `style-src 'self' 'nonce-${nonce}'`,
        "img-src 'self' blob: data:",
        "font-src 'self'",
        "connect-src 'self'",
        "media-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        "manifest-src 'self'",
        ...(https ? ["upgrade-insecure-requests"] : [])
    ].join("; ")
    const requestHeaders = new Headers(request.headers)
    // Overwrite anything the client sent: only the proxy decides the nonce.
    requestHeaders.set("x-nonce", nonce)
    requestHeaders.set("Content-Security-Policy", csp)
    const response = NextResponse.next({ request: { headers: requestHeaders } })
    response.headers.set("Content-Security-Policy", csp)
    response.headers.set("X-Frame-Options", "DENY")
    response.headers.set("X-Content-Type-Options", "nosniff")
    response.headers.set("Referrer-Policy", "no-referrer")
    response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
    response.headers.set("Cross-Origin-Opener-Policy", "same-origin")
    if (https) response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response
}

export const config = {
    matcher: [
        {
            source: "/((?!api|_next/static|_next/image|favicon.ico|fonts).*)",
            missing: [
                { type: "header", key: "next-router-prefetch" },
                { type: "header", key: "purpose", value: "prefetch" }
            ]
        }
    ]
}
