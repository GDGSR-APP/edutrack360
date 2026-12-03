# Image du generateur de donnees fictives (DEV LOCAL). Distincte de
# infra/etl/Dockerfile : le generateur ne fait pas partie du chemin de l'ETL.
ARG NODE_IMAGE=node:22.14.0-alpine3.21

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc --project tsconfig.json --outDir dist --module commonjs --noEmit false --declaration false

FROM ${NODE_IMAGE} AS generateur
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
RUN mkdir -p /sortie && chown node:node /sortie
USER node
ENTRYPOINT ["node", "dist/dev/generer.js", "--sortie=/sortie"]
