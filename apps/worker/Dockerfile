# syntax=docker/dockerfile:1

# Se usa node:24-slim (Debian/glibc) en lugar de Alpine (musl) porque
# @napi-rs/canvas, sharp y pdfjs-dist dependen de binarios nativos y librerías
# del sistema compiladas contra glibc (libstdc++, fontconfig, ABI nativa),
# evitando fallos de carga dinámica o compilaciones frágiles en musl.
FROM node:24-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    fontconfig \
    fonts-dejavu-core \
    openssl \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable \
  && corepack prepare pnpm@10.31.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY packages/database/package.json ./packages/database/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY apps/worker/package.json ./apps/worker/

RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
  pnpm install --filter @kornhwa/worker... --frozen-lockfile --store-dir=/pnpm/store

FROM deps AS builder
COPY packages/database ./packages/database
RUN pnpm --filter @kornhwa/database generate \
  && pnpm --filter @kornhwa/database build

COPY apps/worker ./apps/worker
RUN pnpm --filter @kornhwa/worker build

FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app

COPY --from=builder --chown=node:node /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages/database/package.json ./packages/database/
COPY --from=builder --chown=node:node /app/packages/database/prisma ./packages/database/prisma
COPY --from=builder --chown=node:node /app/packages/database/dist ./packages/database/dist
COPY --from=builder --chown=node:node /app/packages/database/node_modules ./packages/database/node_modules
COPY --from=builder --chown=node:node /app/apps/worker/package.json ./apps/worker/
COPY --from=builder --chown=node:node /app/apps/worker/dist ./apps/worker/dist
COPY --from=builder --chown=node:node /app/apps/worker/node_modules ./apps/worker/node_modules

USER node

CMD ["node", "apps/worker/dist/src/main.js"]
