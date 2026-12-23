import Head from "next/head"
import Link from "next/link"
import { Brand } from "@/components/Logo"

export default function ServerErrorPage() {
    return (
        <>
            <Head><title>Something went wrong · Mingrove</title></Head>
            <main className="auth-page" id="main">
                <div className="auth-card">
                    <Brand />
                    <div className="card stack">
                        <h1>Something went wrong</h1>
                        <p className="secondary">Something went wrong on our side. Try again in a moment.</p>
                        <Link className="button" href="/">Go to your feed</Link>
                    </div>
                </div>
            </main>
        </>
    )
}
