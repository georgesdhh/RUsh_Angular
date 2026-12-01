# =============================================================================
# RUsh — image de production : le back NestJS sert l'API (/api) ET le site Angular.
# Un seul service à héberger (Render, Railway, Fly.io, un VPS…), un seul lien pour les étudiants.
#   docker build -t rush .
#   docker run -p 3000:3000 --env-file back/.env -e NODE_ENV=production rush
# =============================================================================

# ---- 1. Build du front (Angular) ----
FROM node:24-alpine AS front
WORKDIR /app/front
COPY front/package.json front/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY front/ ./
RUN npx ng build

# ---- 2. Build du back (NestJS) ----
FROM node:24-alpine AS back
WORKDIR /app/back
COPY back/package.json back/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY back/ ./
RUN npm run build && npm prune --omit=dev

# ---- 3. Image finale (légère : pas de sources ni d'outils de build) ----
FROM node:24-alpine
ENV NODE_ENV=production \
    PORT=3000 \
    FRONT_DIST=/app/public
WORKDIR /app
COPY --from=back /app/back/node_modules ./node_modules
COPY --from=back /app/back/dist ./dist
COPY --from=back /app/back/package.json ./package.json
COPY --from=front /app/front/dist/rush-frontend/browser ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1
CMD ["node", "dist/main"]
