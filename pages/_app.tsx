import "@fontsource-variable/bricolage-grotesque/opsz.css"
import "@fontsource-variable/instrument-sans"
import "../styles/globals.css"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { AppProps } from "next/app"
import Head from "next/head"
import { useState } from "react"
import { ApiError } from "@/lib/client/api"
import { SessionProvider } from "@/lib/client/session"
import type { AuthView } from "@/lib/client/types"
import { ToastProvider } from "@/components/ui"

export default function MingroveApp({ Component, pageProps }: AppProps<{ auth?: AuthView }>) {
    const [queryClient] = useState(() => new QueryClient({
        defaultOptions: {
            queries: {
                staleTime: 15_000,
                refetchOnWindowFocus: false,
                // Authorization and validation failures are final; only retry transient errors.
                retry: (count, error) => count < 2 && (!(error instanceof ApiError) || error.status >= 500 || error.status === 0)
            },
            mutations: { retry: false }
        }
    }))
    return (
        <QueryClientProvider client={queryClient}>
            <SessionProvider initial={pageProps.auth}>
                <ToastProvider>
                    <Head>
                        <title>Mingrove</title>
                        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
                    </Head>
                    <Component {...pageProps} />
                </ToastProvider>
            </SessionProvider>
        </QueryClientProvider>
    )
}
