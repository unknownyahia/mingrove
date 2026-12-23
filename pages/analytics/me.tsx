import Head from "next/head"
import { AppShell } from "@/components/AppShell"
import { Trends } from "@/components/Trends"
import { guard } from "@/lib/server/pages"

export const getServerSideProps = guard("member")

export default function OwnAnalyticsPage() {
    return (
        <AppShell title="Your activity" rail={false} wide>
            <Head><title>Your activity · Mingrove</title></Head>
            <h1>Your activity</h1>
            <p className="secondary">How your posts and profile have been doing. Only you can see this.</p>
            <Trends endpoint="/api/analytics/me" basePath="/analytics/me" />
        </AppShell>
    )
}
