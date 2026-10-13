# API and background worker. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t baltic-nexus-api .
# Works on amd64 and arm64; build on the target machine.

FROM node:24-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter api
COPY apps/api apps/api
RUN pnpm --filter api build \
 && pnpm --filter api deploy --prod --legacy /out

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out .
# Uploaded files when STORAGE_DRIVER=local; mount a volume here so they survive rebuilds.
# The help assistant's embedding model is cached in /app/models (a volume in production).
RUN mkdir -p /app/storage/files /app/models && chown -R node:node /app/storage /app/models
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Apply pending migrations, then start. Migrations are additive and safe to run on every start.
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec node --enable-source-maps dist/main.js"]
