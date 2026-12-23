import type { GetServerSideProps } from "next"
import { guard } from "@/lib/server/pages"

// /admin opens the report queue after the staff check.
export const getServerSideProps: GetServerSideProps = async ctx => {
    const result = await guard("staff")(ctx)
    if ("props" in result) return { redirect: { destination: "/admin/reports", permanent: false } }
    return result
}

export default function AdminIndex() {
    return null
}
