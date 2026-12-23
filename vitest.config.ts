import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

const alias = { "@": fileURLToPath(new URL(".", import.meta.url)) }

export default defineConfig({
    resolve: { alias },
    test: {
        projects: [
            {
                resolve: { alias },
                test: {
                    name: "unit",
                    include: ["tests/unit/**/*.test.ts"],
                    environment: "node",
                    setupFiles: ["tests/setup/env.ts"]
                }
            },
            {
                resolve: { alias },
                test: {
                    name: "integration",
                    include: ["tests/integration/**/*.test.ts"],
                    environment: "node",
                    globalSetup: ["tests/setup/global-db.ts"],
                    setupFiles: ["tests/setup/env.ts", "tests/setup/database.ts", "tests/setup/contract.ts"],
                    testTimeout: 30_000,
                    hookTimeout: 60_000,
                    pool: "forks",
                    maxWorkers: 2
                }
            }
        ]
    }
})
