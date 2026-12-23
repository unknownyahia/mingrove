import Head from "next/head"
import { AdminNav } from "@/components/AdminNav"
import { AppShell } from "@/components/AppShell"
import { Trends } from "@/components/Trends"
import { guard } from "@/lib/server/pages"

export const getServerSideProps = guard("admin")

export default function OperationalAnalyticsPage() {
    return (
        <AppShell title="Analytics" rail={false} wide>
            <Head><title>Analytics · Mingrove staff</title></Head>
            <h1>Administration</h1>
            <AdminNav />
            <p className="secondary">Community-wide activity. Counts are aggregates; no individual member is identified.</p>
            <Trends endpoint="/api/admin/analytics" basePath="/admin/analytics" />
        </AppShell>
    )
}
