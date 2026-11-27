#!/usr/bin/env bash
# Bootstrap du gabarit de source PERSISTANT pour la suite de tests du job
# ETL (Phase 7) - distinct du conteneur JETABLE de
# infra/prod-etl-reader/local-verify/run.sh. Reutilise les MEMES fichiers
# reels (000a, 000, 002, 003-grants.sql + column-map.sed), sans jamais les
# modifier, pour que le job teste exactement les memes scripts que ceux
# prepares pour la production - jamais un gabarit divergent.
#
# JAMAIS la production. Ce script ne prend aucun parametre d'hote distant
# - il cible exclusivement le conteneur local demarre par
# infra/docker-compose.test.yml (service postgres-source-test, port 55434).
set -euo pipefail
cd "$(dirname "$0")/../.."
PROD_ETL_DIR="infra/prod-etl-reader"
CONTAINER=infra-postgres-source-test-1

psql_super() { MSYS_NO_PATHCONV=1 docker exec -e PGPASSWORD=standin_local_only_admin "$CONTAINER" psql -U supabase_admin -h localhost -v ON_ERROR_STOP=1 "$@" postgres; }
psql_postgres() { MSYS_NO_PATHCONV=1 docker exec -u postgres "$CONTAINER" psql -v ON_ERROR_STOP=1 "$@" postgres; }

cp_in() { docker cp "$1" "$CONTAINER:/tmp/$(basename "$1")"; }

echo "=== 000a : topologie supabase_admin/postgres ==="
cp_in "$PROD_ETL_DIR/local-verify/000a-setup-admin-roles.sql"
psql_postgres -f /tmp/000a-setup-admin-roles.sql

echo "=== 000 : gabarit de source (AS postgres, non-super) ==="
cp_in "$PROD_ETL_DIR/local-verify/000-setup-standin-source.sql"
psql_postgres -f /tmp/000-setup-standin-source.sql

echo "=== 002 : creation du role de lecture (jour 1), AS supabase_admin ==="
cp_in "$PROD_ETL_DIR/002-create-role.sql"
psql_super -f /tmp/002-create-role.sql

echo "=== 003 : octroi des droits (jour 2), AS supabase_admin, resolu puis COMMIT reel ==="
sed -f "$PROD_ETL_DIR/local-verify/column-map.sed" "$PROD_ETL_DIR/003-grants.sql" > /tmp/003-grants-resolved.sql
sed 's/^ROLLBACK;$/COMMIT;/; s/^-- COMMIT;$//' /tmp/003-grants-resolved.sql > /tmp/003-grants-commit.sql
docker cp /tmp/003-grants-commit.sql "$CONTAINER:/tmp/003-grants-commit.sql"
psql_super -f /tmp/003-grants-commit.sql

echo "=== LOGIN + mot de passe (jetable, local uniquement) ==="
psql_super -c "ALTER ROLE etl_source_reader_role LOGIN PASSWORD 'standin_local_only';"

echo "=== Bootstrap termine : etl_source_reader_role pret, conteneur PERSISTANT (pas de nettoyage) ==="
