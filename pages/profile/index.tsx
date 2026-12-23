import type { GetServerSideProps } from "next"
import { loadAuthView, routeForView } from "@/lib/server/pages"

// /profile opens the signed-in member's own profile.
export const getServerSideProps: GetServerSideProps = async ctx => {
    ctx.res.setHeader("Cache-Control", "private, no-store")
    const view = await loadAuthView(ctx)
    if (view.state === "MEMBER") return { redirect: { destination: `/profile/${view.account.id}`, permanent: false } }
    if (view.state === "ANONYMOUS") return { redirect: { destination: "/login?next=%2Fprofile", permanent: false } }
    return { redirect: { destination: routeForView(view), permanent: false } }
}

export default function OwnProfileRedirect() {
    return null
}
