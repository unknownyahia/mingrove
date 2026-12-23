import { Bookmark } from "lucide-react"
import Head from "next/head"
import { AppShell } from "@/components/AppShell"
import { NoPosts, PostList } from "@/components/PostList"
import { guard } from "@/lib/server/pages"

export const getServerSideProps = guard("member")

export default function BookmarksPage() {
    return (
        <AppShell title="Saved posts">
            <Head><title>Saved posts · Mingrove</title></Head>
            <h1>Saved posts</h1>
            <p className="secondary">Only you can see what you've saved.</p>
            <PostList queryKey={["posts", "bookmarks"]} path="/api/bookmarks?limit=20" empty={
                <NoPosts title="Nothing saved yet"><Bookmark aria-hidden /><p>Use the bookmark on any post to keep it here.</p></NoPosts>
            } />
        </AppShell>
    )
}
