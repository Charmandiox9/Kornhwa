# syntax=docker/dockerfile:1

FROM node:24-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.31.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY packages/database/package.json ./packages/database/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY apps/worker/package.json ./apps/worker/

RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
  pnpm install --filter @kornhwa/web... --filter @kornhwa/database... --frozen-lockfile --store-dir=/pnpm/store

FROM deps AS builder
COPY packages/database ./packages/database
RUN pnpm --filter @kornhwa/database generate \
  && pnpm --filter @kornhwa/database build

ARG API_ORIGIN=http://api:4000
ARG MEDIA_ORIGIN=
ENV API_ORIGIN=$API_ORIGIN
ENV MEDIA_ORIGIN=$MEDIA_ORIGIN

COPY apps/web ./apps/web
RUN --mount=type=cache,id=next-cache,target=/app/apps/web/.next/cache \
  pnpm --filter @kornhwa/web build

FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
WORKDIR /app

COPY --from=builder --chown=node:node /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/apps/web/package.json ./apps/web/
COPY --from=builder --chown=node:node /app/apps/web/next.config.ts ./apps/web/
COPY --from=builder --chown=node:node /app/apps/web/public ./apps/web/public
COPY --from=builder --chown=node:node /app/apps/web/.next ./apps/web/.next
COPY --from=builder --chown=node:node /app/apps/web/node_modules ./apps/web/node_modules

USER node
EXPOSE 3000

CMD ["pnpm", "--filter", "@kornhwa/web", "start"]
