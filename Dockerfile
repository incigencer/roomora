# Roomora — single container running Next.js and the realtime server on one port.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build && npm prune --omit=dev --include=prod

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
RUN addgroup -S roomora && adduser -S roomora -G roomora
COPY --from=build --chown=roomora:roomora /app/package.json ./
COPY --from=build --chown=roomora:roomora /app/node_modules ./node_modules
COPY --from=build --chown=roomora:roomora /app/.next ./.next
COPY --from=build --chown=roomora:roomora /app/public ./public
COPY --from=build --chown=roomora:roomora /app/drizzle ./drizzle
COPY --from=build --chown=roomora:roomora /app/src ./src
COPY --from=build --chown=roomora:roomora /app/scripts ./scripts
COPY --from=build --chown=roomora:roomora /app/server.ts /app/next.config.ts /app/tsconfig.json ./
USER roomora
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://localhost:3000/api/health || exit 1
CMD ["node", "--import", "./scripts/production-env.mjs", "--import", "tsx", "server.ts"]
