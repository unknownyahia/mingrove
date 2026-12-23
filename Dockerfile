# syntax=docker/dockerfile:1.7
# Mingrove application image (PLAN section 12, "Container and configuration work").
# Targets:
#   runtime  web (`next start`) and worker (`npm run worker`), non-root, no dev dependencies
#   migrate  the pinned Prisma CLI for `prisma migrate deploy` (release job only)
# Pin NODE_IMAGE to a digest at release: docker buildx imagetools inspect node:24.24.0-bookworm-slim
ARG NODE_IMAGE=node:24.24.0-bookworm-slim

FROM ${NODE_IMAGE} AS base
ENV NEXT_TELEMETRY_DISABLED=1 \
    npm_config_fund=false \
    npm_config_audit=false
WORKDIR /app

# All dependencies, for building and for the migration CLI.
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# Production dependencies only (tsx runs the worker from TypeScript sources).
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM deps AS build
# Prisma reads the OpenSSL version while it generates the client. Without
# OpenSSL every build logged "failed to detect the libssl/openssl version",
# the warning that once announced a real failure (P-008), so a real one would
# have looked routine (P-032). The build now fails if that warning returns.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
COPY . .
# The Turbopack cache under .next/cache is only for rebuilds; it stays out of
# the images.
RUN npx prisma generate > /tmp/prisma-generate.log 2>&1; status=$?; cat /tmp/prisma-generate.log; \
    [ "$status" -eq 0 ] && ! grep -q "failed to detect the libssl" /tmp/prisma-generate.log \
    && node scripts/build-contract.mjs --check \
    && npm run build \
    && rm -rf .next/cache /tmp/prisma-generate.log

# The release job's migration runner: the pinned Prisma CLI, the schema and
# the migrations, nothing else from the build. The schema engine links against
# the system OpenSSL, which the slim base image does not include; without it
# Prisma falls back to the OpenSSL 1.1 engine, which cannot run on bookworm.
FROM base AS migrate
ENV CHECKPOINT_DISABLE=1
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma/schema.prisma ./prisma/schema.prisma
COPY prisma/migrations ./prisma/migrations
# Fetches the schema engine at build time and checks it is an OpenSSL 3 build
# (debian-openssl-3.0.x on x86-64, linux-arm64-openssl-3.0.x on Apple silicon).
RUN node_modules/.bin/prisma --version | tee /tmp/prisma-version.txt \
    && grep "Schema Engine" /tmp/prisma-version.txt | grep -q "openssl-3.0.x" \
    && rm /tmp/prisma-version.txt
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

FROM base AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN groupadd --system --gid 10001 mingrove \
    && useradd --system --uid 10001 --gid mingrove --home-dir /app --shell /usr/sbin/nologin mingrove
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/package-lock.json /app/next.config.mjs /app/tsconfig.json ./
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/generated ./generated
COPY --from=build /app/lib ./lib
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/data ./data
COPY --from=build /app/prisma/migrations ./prisma/migrations
COPY --from=build /app/prisma/seed ./prisma/seed
# Build output and sources are read-only to the service user; it only writes
# to /tmp (export staging) and mounted volumes.
RUN chown -R root:root /app && chmod -R a-w /app \
    && mkdir -p /app/.next/cache && chown mingrove:mingrove /app/.next/cache \
    && node -e "require('@node-rs/argon2'); require('sharp'); console.log('native modules load')"
USER mingrove
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health/live').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node_modules/.bin/next", "start", "-p", "3000", "-H", "0.0.0.0"]
