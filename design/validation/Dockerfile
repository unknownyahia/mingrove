# Disposable design proof. This is not the application's production Dockerfile.
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /proof
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
RUN chown node:node /proof
USER node
COPY --chown=node:node validation/package.json validation/package-lock.json ./
RUN npm ci --audit=false --fund=false
# D-09: fetch and checksum-verify the Prisma schema engine while building, so
# migrations never download an engine at deploy time. Set PRISMA_ENGINES_MIRROR
# as a build argument when the default engine host is not reachable.
ARG PRISMA_ENGINES_MIRROR
ENV CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1
RUN node_modules/.bin/prisma --version
COPY --chown=node:node schema/ ./reference/
COPY --chown=node:node schema/v1.prisma ./prisma/schema.prisma
COPY --chown=node:node validation/prisma.config.ts validation/next.config.mjs validation/tsconfig.json ./
COPY --chown=node:node validation/scripts/ ./scripts/
COPY --chown=node:node validation/pages/ ./pages/
COPY --chown=node:node validation/lib/ ./lib/
# Prisma config requires a syntactically valid URL for schema tooling.
ENV DATABASE_URL=postgresql://proof:fixture-only@127.0.0.1:5432/proof
RUN npm run prepare:migrations && npm run generate
RUN npm run typecheck && npm run build
EXPOSE 3000
CMD ["npm", "run", "start"]
