# Lottorito app/migration image — Node 22, build + production deps only.
FROM node:22-alpine AS build
WORKDIR /repo/platform
COPY platform/package.json platform/package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev
COPY platform/ .
RUN npm run build || npx tsc -p tsconfig.json

FROM node:22-alpine
WORKDIR /repo
RUN mkdir -p deploy platform
COPY --from=build /repo/platform/dist ./platform/dist
COPY --from=build /repo/platform/node_modules ./platform/node_modules
COPY --from=build /repo/platform/package.json ./platform/package.json
COPY --from=build /repo/platform/tsconfig.json ./platform/tsconfig.json
COPY platform/db ./platform/db
COPY deploy ./deploy
ENV NODE_ENV=production
CMD ["node", "platform/dist/src/server.js"]
