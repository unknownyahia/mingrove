import Link from "next/link"
import { AuthLayout } from "@/components/AuthLayout"
import { guard } from "@/lib/server/pages"

export const getServerSideProps = guard("any")

export default function CheckEmailPage() {
    return (
        <AuthLayout title="Confirm your email first" footer={<Link href="/verify-email">Send a new link</Link>}>
            <p>Your account is waiting for email confirmation. Open the link we sent you, then sign in again.</p>
        </AuthLayout>
    )
}
