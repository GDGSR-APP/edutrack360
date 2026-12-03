# Image du job ETL et de l'outil de migrations - EduTrack360.
#
# Construite sur GDServer depuis un commit precis du depot (contexte = racine
# du depot) :
#   docker build -f infra/etl/Dockerfile --target etl        -t edutrack-etl:<sha> .
#   docker build -f infra/etl/Dockerfile --target migrations -t edutrack-migrations:<sha> .
#
# AUCUN secret dans l'image : les trois chaines de connexion sont fournies a
# l'execution par variables d'environnement (src/etl/config.ts echoue
# bruyamment si l'une manque). La construction a besoin d'une sortie
# internet (npm ci) ; l'execution n'en a besoin que vers la Supabase source.
#
# Procedure d'execution : docs/phase7/dossier-premier-chargement-reel.md,
# sections 1.5, 1.2 et 4.4.

ARG NODE_IMAGE=node:22.14.0-alpine3.21

# --- Compilation : meme commande que celle verifiee en Phase 7 (section 1.2) ---
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
# Le generateur de donnees fictives (src/dev) ne doit JAMAIS entrer dans l'image
# ETL de production. Construction multi-etapes : l'etape finale `etl` ne copie
# que dist/ (COPY --from=build), jamais src/. Le rm ci-dessous garantit en plus
# que dist/ ne contient pas dist/dev. (Un .dockerignore global est exclu : il
# casserait le build de infra/dev/Dockerfile, qui a besoin de src/dev.)
RUN rm -rf src/dev
RUN npx tsc --project tsconfig.json --outDir dist --module commonjs --noEmit false --declaration false

# --- Migrations : node-pg-migrate (dependance de developpement) + migrations/ ---
FROM ${NODE_IMAGE} AS migrations
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts && npm cache clean --force
COPY migrations ./migrations
USER node
# DATABASE_URL est lu dans l'environnement par node-pg-migrate.
ENTRYPOINT ["npx", "--no-install", "node-pg-migrate"]
CMD ["up"]

# --- Job ETL : dependances d'execution seulement, code compile ---
FROM ${NODE_IMAGE} AS etl
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
ENTRYPOINT ["node", "dist/etl/cli.js"]
