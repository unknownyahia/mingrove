import { dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
    reactStrictMode: true,
    poweredByHeader: false,
    outputFileTracingRoot: __dirname,
    // Native and server-only packages stay external to the server bundle.
    serverExternalPackages: ["@node-rs/argon2", "sharp", "pg", "@prisma/adapter-pg", "nodemailer", "busboy", "yazl", "@aws-sdk/client-s3"],
    // Every response, static assets included, forbids MIME sniffing (ASVS 3.4.4).
    async headers() {
        return [{ source: "/:path*", headers: [{ key: "X-Content-Type-Options", value: "nosniff" }] }]
    }
};

export default nextConfig;
