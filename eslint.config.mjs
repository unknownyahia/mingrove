import nextVitals from "eslint-config-next/core-web-vitals"
import nextTypescript from "eslint-config-next/typescript"

// Lint configuration (WP1). Next's Core Web Vitals and TypeScript presets,
// plus project boundaries: browser code never imports server modules (type
// imports are erased and allowed), and no inline style attributes, which the
// nonce CSP would block.

const serverOnly = {
    patterns: [
        {
            group: ["@/lib/server/*", "**/lib/server/*", "../server/*", "../../lib/server/*", "!@/lib/server/pages"],
            allowTypeImports: true,
            message: "Browser code must not import server modules. Use a type-only import or move the logic to lib/client."
        },
        {
            group: ["@/generated/*", "**/generated/prisma/*"],
            allowTypeImports: true,
            message: "The Prisma client is server-only."
        }
    ]
}

const config = [
    {
        ignores: [".next/**", "node_modules/**", "generated/**", "lib/api/contract.generated.ts", "coverage/**", "playwright-report/**", "test-results/**", "design/**", "next-env.d.ts"]
    },
    ...nextVitals,
    ...nextTypescript,
    {
        rules: {
            "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
            "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports", disallowTypeAnnotations: false }],
            "no-console": ["error", { allow: ["warn", "error"] }],
            eqeqeq: ["error", "always"],
            // Apostrophes and quotes in JSX text are fine; only catch stray > and }.
            "react/no-unescaped-entities": ["error", { forbid: [">", "}"] }],
            // Media is served by the authorizing /api/media route with private
            // caching (D-16); next/image would proxy it through the optimizer.
            "@next/next/no-img-element": "off"
        }
    },
    {
        files: ["components/**/*.{ts,tsx}", "lib/client/**/*.{ts,tsx}"],
        rules: {
            "no-restricted-imports": ["error", serverOnly],
            "react/forbid-dom-props": ["error", { forbid: ["style"] }],
            "react/forbid-component-props": ["error", { forbid: ["style"] }]
        }
    },
    {
        // Pages may import lib/server/pages for getServerSideProps (stripped from the
        // client bundle by Next), but nothing else from the server.
        files: ["pages/**/*.tsx"],
        ignores: ["pages/api/**", "pages/_document.tsx"],
        rules: {
            "no-restricted-imports": ["error", {
                patterns: [{
                    group: ["@/lib/server/*", "!@/lib/server/pages"],
                    allowTypeImports: true,
                    message: "Pages may only import guard helpers from lib/server/pages."
                }]
            }],
            "react/forbid-dom-props": ["error", { forbid: ["style"] }]
        }
    },
    {
        // Command-line scripts, seeds and tests print to the console.
        files: ["scripts/**", "prisma/**", "tests/**"],
        rules: { "no-console": "off" }
    },
    {
        // Test helpers read untyped JSON bodies.
        files: ["tests/**"],
        rules: { "@typescript-eslint/no-explicit-any": "off" }
    }
]

export default config
