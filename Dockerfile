FROM node:24.24.0-bookworm-slim AS base
WORKDIR /app
RUN npm install --global pnpm@11.18.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/

FROM base AS web
RUN pnpm install --frozen-lockfile
COPY scripts/compress.mjs scripts/responsive.mjs ./scripts/
COPY frontend/index.html frontend/vite.config.js ./frontend/
COPY frontend/src ./frontend/src
COPY frontend/public/media ./frontend/public/media
RUN pnpm build

FROM base AS production
RUN pnpm --filter @risen/backend install --prod --frozen-lockfile

FROM node:24.24.0-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0
COPY --from=production /app/node_modules ./node_modules
COPY --from=production /app/backend/node_modules ./backend/node_modules
COPY backend/*.js backend/package.json backend/catalog.json ./backend/
COPY --from=web /app/frontend/dist ./frontend/dist
RUN mkdir .local && chown node:node .local
USER node
EXPOSE 5000
CMD ["node", "backend/server.js"]
