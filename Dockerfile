# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable

# ---- Dependencies stage ----
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# ---- Build stage ----
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Public client config baked into the Next.js bundle at build time
ARG NEXT_PUBLIC_APP_KEY=cbs
ARG NEXT_PUBLIC_CENTRAL_BRANCH=JB9999
ARG NEXT_PUBLIC_LOGOUT_TIME=10
ARG NEXT_PUBLIC_LOOKUP_PAGE_SIZE=1000
ARG NEXT_PUBLIC_MAX_OPEN_TABS=15

ENV NEXT_PUBLIC_APP_KEY=$NEXT_PUBLIC_APP_KEY \
    NEXT_PUBLIC_CENTRAL_BRANCH=$NEXT_PUBLIC_CENTRAL_BRANCH \
    NEXT_PUBLIC_LOGOUT_TIME=$NEXT_PUBLIC_LOGOUT_TIME \
    NEXT_PUBLIC_LOOKUP_PAGE_SIZE=$NEXT_PUBLIC_LOOKUP_PAGE_SIZE \
    NEXT_PUBLIC_MAX_OPEN_TABS=$NEXT_PUBLIC_MAX_OPEN_TABS \
    NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production \
    DATA_SOURCE=static \
    CACHE_ENABLED=false

RUN pnpm build

# ---- Runtime stage ----
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]
