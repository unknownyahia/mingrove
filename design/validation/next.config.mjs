/** @type {import("next").NextConfig} */
const nextConfig = {
    reactStrictMode: true,
    serverExternalPackages: ["@node-rs/argon2", "sharp", "pg", "@prisma/adapter-pg"]
}

export default nextConfig
