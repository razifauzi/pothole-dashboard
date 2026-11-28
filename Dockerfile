# Production image: API + SPA + migrations. See docs/deploy/dokploy.md.

FROM node:24-bookworm-slim AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false \
    CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1
WORKDIR /app

# Builds the React SPA when the web workspace exists (Plan 5); otherwise leaves an empty web/dist.
FROM base AS web-build
COPY . .
RUN npm ci \
 && if [ -d web ]; then npm run build -w @pothole/web; fi \
 && mkdir -p web/dist

# Production dependencies of the server only (native binaries resolved for linux-x64 here).
FROM base AS prod-deps
COPY . .
RUN npm ci --omit=dev -w @pothole/server \
 && cd server && npx --no-install prisma generate

FROM base AS runtime
ENV NODE_ENV=production PORT=3000 PHOTO_DIR=/data/photos WEB_DIST_DIR=/app/web/dist \
    PATH=/app/node_modules/.bin:$PATH
COPY --from=prod-deps /app/package.json ./package.json
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/shared ./shared
COPY --from=prod-deps /app/server ./server
COPY --from=web-build /app/web/dist ./web/dist
RUN mkdir -p /data/photos && chown -R node:node /data
USER node
WORKDIR /app/server
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["sh", "-c", "prisma migrate deploy && exec node --import tsx src/index.ts"]
