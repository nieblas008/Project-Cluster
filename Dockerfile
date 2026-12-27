FROM node:24-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

FROM manifests AS build
RUN npm ci
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN npm run build

# The server is a bundle that only needs its own packages from npm. The site is plain files.
FROM manifests AS packages
RUN npm ci --omit=dev --omit=peer --omit=optional --workspace=@cluster/server

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=packages --chown=node:node /app/node_modules node_modules
COPY --from=build --chown=node:node /app/apps/server/package.json apps/server/
COPY --from=build --chown=node:node /app/apps/server/dist apps/server/dist
COPY --from=build --chown=node:node /app/apps/server/drizzle apps/server/drizzle
COPY --from=build --chown=node:node /app/apps/web/dist apps/web/dist
USER node
EXPOSE 2567
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s \
  CMD ["node", "-e", "fetch('http://localhost:2567/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--enable-source-maps", "apps/server/dist/index.js"]
