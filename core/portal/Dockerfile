# syntax=docker/dockerfile:1
# Standards Portal for a server (app.dashapp.cloud): Node 24 runs the TypeScript server directly, git publishes apps.
# The repository lives in a volume at /repo (cloned on first start), portal data in /data.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server ./server
COPY --from=build /app/dist ./dist
# The organization portals' catalog, passed as a named build context:
#   docker build --build-context catalog=core/platform/catalog core/portal
COPY --from=catalog apps.json /app/catalog/apps.json
COPY docker-entrypoint.sh /usr/local/bin/portal-entrypoint
RUN chmod 755 /usr/local/bin/portal-entrypoint && mkdir -p /data /repo && chown node:node /data /repo
ENV NODE_ENV=production PORTAL_BIND_HOST=0.0.0.0 PORTAL_PORT=4800 PORTAL_DATA_DIR=/data PORTAL_REPO_ROOT=/repo \
    PORTAL_CATALOG_FILE=/app/catalog/apps.json
USER node
EXPOSE 4800
ENTRYPOINT ["portal-entrypoint"]
