# API, background worker and the job queue's Redis in one image, for a single small machine on Fly.io.
# Build from the repository root (see deploy/fly/README.md). The build stage is the same as apps/api/Dockerfile;
# keep the two in step.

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
# The queue needs Redis next to the API. A second machine for it would go over the free allowance.
RUN apt-get update && apt-get install -y --no-install-recommends redis-server && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=node:node /out .
COPY --chown=node:node deploy/fly/start.sh /app/start.sh
RUN chmod +x /app/start.sh
USER node
EXPOSE 4000
CMD ["/app/start.sh"]
