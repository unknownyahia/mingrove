import Document, { type DocumentContext, type DocumentInitialProps, Head, Html, Main, NextScript } from "next/document"

interface Props extends DocumentInitialProps {
    nonce?: string
}

// Applies the theme before first paint without a flash (only a harmless
// "light" | "dark" | "system" value is stored).
const THEME_SCRIPT = `try{var t=localStorage.getItem("mingrove-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`

export default class MingroveDocument extends Document<Props> {
    static override async getInitialProps(ctx: DocumentContext): Promise<Props> {
        const initial = await Document.getInitialProps(ctx)
        const nonce = ctx.req?.headers?.["x-nonce"]
        return { ...initial, nonce: typeof nonce === "string" ? nonce : undefined }
    }

    override render() {
        const { nonce } = this.props
        return (
            <Html lang="en">
                <Head nonce={nonce}>
                    <meta name="color-scheme" content="light dark" />
                    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
                    <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
                </Head>
                <body>
                    <Main />
                    <NextScript nonce={nonce} />
                </body>
            </Html>
        )
    }
}
