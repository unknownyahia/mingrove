import Head from "next/head"
import Link from "next/link"
import { Brand } from "@/components/Logo"

export default function NotFoundPage() {
    return (
        <>
            <Head><title>Page not found · Mingrove</title></Head>
            <main className="auth-page" id="main">
                <div className="auth-card">
                    <Brand />
                    <div className="card stack">
                        <h1>Page not found</h1>
                        <p className="secondary">This page doesn't exist, or you don't have access to it.</p>
                        <Link className="button" href="/">Go to your feed</Link>
                    </div>
                </div>
            </main>
        </>
    )
}
