#!/usr/bin/env bash
# Verification locale, reproductible, de infra/prod-etl-reader/ - voir
# README.md de ce dossier. Jamais de connexion a la production. Chaque
# verification est une assertion reelle (echec = arret du script avec un
# message clair), pas une ligne qui s'affiche puis continue quoi qu'il
# arrive.
#
# Topologie des roles : reproduit la mesure reelle du directeur de projet
# (05/11/2026) - `postgres` n'est PAS superutilisateur sur la source,
# seul `supabase_admin` l'est. Toutes les operations de jour 1/jour 2/
# rollback s'executent donc ici AS supabase_admin, jamais AS postgres -
# et `postgres` sert au contraire de cas de test pour le garde-fou
# superutilisateur (refus attendu).
set -uo pipefail
cd "$(dirname "$0")"
SCRIPTS_DIR="../"
CONTAINER=prod-etl-reader-verify
WORKDIR="$(pwd)"
FAILED=0

fail() { echo "ECHEC DE VERIFICATION : $1"; FAILED=1; }
assert_contains() { grep -qE "$2" "$1" || fail "motif attendu absent de $1 : $2"; }
assert_empty_diff() {
  if ! diff -q "$1" "$2" >/dev/null; then
    fail "diff non vide entre $1 et $2 :"
    diff "$1" "$2" || true
  fi
}

cleanup() { docker rm -f "$CONTAINER" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "=== Demarrage conteneur PostgreSQL 15 jetable (pas de port hote expose) ==="
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
docker run -d --name "$CONTAINER" -e POSTGRES_PASSWORD=super_local_only postgres:15-alpine >/dev/null
for i in $(seq 1 30); do
  docker exec "$CONTAINER" pg_isready -U postgres >/dev/null 2>&1 && break
  sleep 1
done

# psql_super = supabase_admin (le SEUL role superutilisateur sur la
# source reelle, mesure 05/11/2026) - c'est lui qui execute 002/003/001a/
# 001b. psql_postgres = postgres, APRES qu'on lui ait retire SUPERUSER
# (000a) - sert uniquement au cas de test "executant non-superutilisateur"
# et a la creation du gabarit (les tables doivent etre possedees par un
# role non-super, comme sur la source reelle).
psql_super() { MSYS_NO_PATHCONV=1 docker exec -e PGPASSWORD=standin_local_only_admin "$CONTAINER" psql -U supabase_admin -h localhost -v ON_ERROR_STOP=1 "$@" postgres; }
psql_postgres() { MSYS_NO_PATHCONV=1 docker exec -u postgres "$CONTAINER" psql -v ON_ERROR_STOP=1 "$@" postgres; }
psql_role() { MSYS_NO_PATHCONV=1 docker exec -e PGPASSWORD=standin_local_only "$CONTAINER" psql -U etl_source_reader_role -h localhost -d postgres "$@"; }
cp_in() { docker cp "$1" "$CONTAINER:/tmp/$(basename "$1")"; }
cp_generated() { docker cp "$WORKDIR/$1" "$CONTAINER:/tmp/$1"; }

echo "=== 000a : creation de supabase_admin (superutilisateur), retrait du superutilisateur a postgres ==="
cp_in 000a-setup-admin-roles.sql
psql_postgres -f /tmp/000a-setup-admin-roles.sql > /tmp/log-000a.txt 2>&1 || { fail "000a-setup-admin-roles.sql a echoue"; cat /tmp/log-000a.txt; }
SUPER_CHECK=$(psql_super -t -A -c "SELECT rolsuper FROM pg_roles WHERE rolname='supabase_admin';")
[ "$SUPER_CHECK" = "t" ] || fail "supabase_admin n'est pas superutilisateur apres 000a"
PG_SUPER_CHECK=$(psql_super -t -A -c "SELECT rolsuper FROM pg_roles WHERE rolname='postgres';")
[ "$PG_SUPER_CHECK" = "f" ] || fail "postgres est encore superutilisateur apres 000a (devrait etre f, mesure reelle du 05/11/2026)"

echo "=== 000 : gabarit de source (execute AS postgres, non-super, proprietaire des tables - comme sur la source reelle) ==="
cp_in 000-setup-standin-source.sql
psql_postgres -f /tmp/000-setup-standin-source.sql > /tmp/log-000.txt 2>&1 || { fail "000-setup-standin-source.sql a echoue"; cat /tmp/log-000.txt; }

snapshot() {
  docker exec -u postgres "$CONTAINER" psql -t -A -F'|' -c "
  SELECT 'relacl' k, c.relname::text o, c.relacl::text v FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND c.relacl IS NOT NULL
  UNION ALL SELECT 'attacl', c.relname||'.'||a.attname, a.attacl::text FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND a.attacl IS NOT NULL
  UNION ALL SELECT 'proacl', p.proname, p.proacl::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND p.proacl IS NOT NULL
  UNION ALL SELECT 'nspacl', n.nspname, n.nspacl::text FROM pg_namespace n WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspacl IS NOT NULL
  UNION ALL SELECT 'authmember', me.rolname||'->'||r.rolname, 'member' FROM pg_auth_members m JOIN pg_roles me ON me.oid=m.member JOIN pg_roles r ON r.oid=m.roleid
  UNION ALL SELECT 'role', rolname, rolname FROM pg_roles WHERE rolname LIKE 'etl_source_reader_role%'
  ORDER BY 1,2;" postgres
}
# Portee connue, non exhaustive : relacl/attacl/proacl/nspacl/pg_auth_members
# couvrent les droits de table/colonne/fonction/schema/appartenance. Ne
# couvre PAS datacl (droits au niveau base), defaclacl (droits par defaut
# futurs) ni typacl (types) - aucun de ces trois n'est touche par les
# scripts de ce dossier, mais ce n'est pas verifie ici.

echo "=== Verification des event triggers DDL (information seulement - un event trigger pourrait intercepter GRANT/REVOKE) ==="
docker exec -u postgres "$CONTAINER" psql -t -A -c "SELECT count(*) FROM pg_event_trigger;" postgres

echo "=== Snapshot baseline ==="
snapshot > "$WORKDIR/snap-0-baseline.txt"

echo "=== 002 : creation du role (jour 1), AS supabase_admin ==="
cp_in "${SCRIPTS_DIR}002-create-role.sql"
psql_super -f /tmp/002-create-role.sql > /tmp/log-002.txt 2>&1 || { fail "002 (premiere execution)"; cat /tmp/log-002.txt; }
psql_super -f /tmp/002-create-role.sql > /tmp/log-002b.txt 2>&1 || { fail "002 (rejoue, idempotence)"; cat /tmp/log-002b.txt; }
assert_contains /tmp/log-002b.txt "existe deja"
DROITS_TABLE=$(psql_super -t -A -c "SELECT count(*) FROM information_schema.table_privileges WHERE grantee='etl_source_reader_role';")
DROITS_COL=$(psql_super -t -A -c "SELECT count(*) FROM information_schema.column_privileges WHERE grantee='etl_source_reader_role';")
[ "$DROITS_TABLE" = "0" ] || fail "002 : droits de table non nuls apres creation ($DROITS_TABLE)"
[ "$DROITS_COL" = "0" ] || fail "002 : droits de colonne non nuls apres creation ($DROITS_COL)"

echo "=== 003 : octroi des droits (jour 2, partie 1), AS supabase_admin ==="
sed -f column-map.sed "${SCRIPTS_DIR}003-grants.sql" > "$WORKDIR/003-grants-resolved.sql"
cp_generated 003-grants-resolved.sql
psql_super -f /tmp/003-grants-resolved.sql > /tmp/log-003-dryrun.txt 2>&1 || { fail "003 dry-run (devrait reussir en ROLLBACK)"; cat /tmp/log-003-dryrun.txt; }
assert_contains /tmp/log-003-dryrun.txt "^ROLLBACK$"
DROITS_COL_APRES_DRYRUN=$(psql_super -t -A -c "SELECT count(*) FROM information_schema.column_privileges WHERE grantee='etl_source_reader_role';")
[ "$DROITS_COL_APRES_DRYRUN" = "0" ] || fail "003 dry-run : a laisse des droits reels ($DROITS_COL_APRES_DRYRUN)"
sed 's/^ROLLBACK;$/COMMIT;/; s/^-- COMMIT;$//' "$WORKDIR/003-grants-resolved.sql" > "$WORKDIR/003-grants-commit.sql"
cp_generated 003-grants-commit.sql
psql_super -f /tmp/003-grants-commit.sql > /tmp/log-003-commit.txt 2>&1 || { fail "003 execution reelle"; cat /tmp/log-003-commit.txt; }
assert_contains /tmp/log-003-commit.txt "^COMMIT$"

echo "=== LOGIN + mot de passe (jetable, local uniquement ; en production : \\password interactif, pas un -v ni un ALTER ROLE en ligne - non teste ici, voir Limites du dossier) ==="
psql_super -c "ALTER ROLE etl_source_reader_role LOGIN PASSWORD 'standin_local_only';" > /dev/null

echo "=== 004 : controle d'apres (reference) ==="
sed -f column-map.sed "${SCRIPTS_DIR}004-post-check.sql" > "$WORKDIR/004-post-check-resolved.sql"
cp_generated 004-post-check-resolved.sql
psql_role -f /tmp/004-post-check-resolved.sql > /tmp/log-004-ref.txt 2>&1
PASS_COUNT=$(grep -c "NOTICE:  PASS" /tmp/log-004-ref.txt || true)
WARN_COUNT=$(grep -c "WARNING:" /tmp/log-004-ref.txt || true)
echo "Reference 004 : $PASS_COUNT PASS, $WARN_COUNT WARNING (attendu : exactement 3 WARNING - heritage PUBLIC sur la fonction DEFINER factice, RLS active signalee sur dim_classes, et l'echec operationnel qui en decoule)"
[ "$WARN_COUNT" = "3" ] || { fail "nombre de WARNING inattendu en reference ($WARN_COUNT, attendu 3)"; cat /tmp/log-004-ref.txt; }
assert_contains /tmp/log-004-ref.txt "ECHEC OPERATIONNEL - public.dim_classes"
assert_contains /tmp/log-004-ref.txt "CONSTAT - heritage PUBLIC preexistant.*admin_reset_password"
# Jamais en ECHEC dans la reference : aucun octroi NOMME au role n'existe
# dans le gabarit tel que 003-grants.sql le construit.
! grep -q "ECHEC - EXECUTE accorde NOMMEMENT" /tmp/log-004-ref.txt || fail "la reference ne doit jamais avoir d'octroi NOMME au role sur une fonction DEFINER"

echo ""
echo "=== Preuve de propriete : AUCUN droit existant modifie (passe propre, AVANT toute mutation de test) ==="
snapshot > "$WORKDIR/snap-1-after-grants.txt"
diff "$WORKDIR/snap-0-baseline.txt" "$WORKDIR/snap-1-after-grants.txt" > "$WORKDIR/diff-1.txt" || true
NON_ROLE_ADDED=$(grep '^>' "$WORKDIR/diff-1.txt" | grep -vc 'etl_source_reader_role' || true)
[ "$NON_ROLE_ADDED" = "0" ] || { fail "diff apres-grants : des lignes AJOUTEES ne mentionnent pas etl_source_reader_role"; cat "$WORKDIR/diff-1.txt"; }
echo "OK - toutes les lignes ajoutees du diff apres-grants mentionnent etl_source_reader_role ($(grep -c '^>' "$WORKDIR/diff-1.txt") lignes)"

cp_in "${SCRIPTS_DIR}001a-rollback-grants-only.sql"
psql_super -f /tmp/001a-rollback-grants-only.sql > /tmp/log-001a-clean.txt 2>&1 || { fail "001a (passe propre)"; cat /tmp/log-001a-clean.txt; }
snapshot > "$WORKDIR/snap-2-after-rollback-A.txt"
diff "$WORKDIR/snap-0-baseline.txt" "$WORKDIR/snap-2-after-rollback-A.txt" > "$WORKDIR/diff-2.txt" || true
DIFF2_LINES=$(grep -c '^[<>]' "$WORKDIR/diff-2.txt" || true)
[ "$DIFF2_LINES" = "1" ] || { fail "diff apres-rollback-A attendu a exactement 1 ligne (role), trouve $DIFF2_LINES"; cat "$WORKDIR/diff-2.txt"; }
assert_contains "$WORKDIR/diff-2.txt" "role\|etl_source_reader_role"
echo "OK - diff apres-rollback-A : exactement 1 ligne (role conserve, sans droit)"
psql_super -f /tmp/001a-rollback-grants-only.sql > /tmp/log-001a-idem.txt 2>&1 || { fail "001a (idempotence)"; cat /tmp/log-001a-idem.txt; }

cp_in "${SCRIPTS_DIR}001b-rollback-drop-role.sql"
psql_super -f /tmp/001b-rollback-drop-role.sql > /tmp/log-001b-clean.txt 2>&1 || { fail "001b (passe propre)"; cat /tmp/log-001b-clean.txt; }
snapshot > "$WORKDIR/snap-3-after-rollback-B.txt"
assert_empty_diff "$WORKDIR/snap-0-baseline.txt" "$WORKDIR/snap-3-after-rollback-B.txt"
echo "OK - diff apres-rollback-B : VIDE, aucune trace"
psql_super -f /tmp/001b-rollback-drop-role.sql > /tmp/log-001b-idem.txt 2>&1 || { fail "001b (idempotence)"; cat /tmp/log-001b-idem.txt; }
assert_contains /tmp/log-001b-idem.txt "n'existe pas"

echo ""
echo "=== Cas limites sur 001a ET 001b (recreation du role a chaque fois) ==="

echo "--- role proprietaire d'un objet ---"
psql_super -f /tmp/002-create-role.sql > /dev/null
psql_super -c "CREATE TABLE public.owned_test(x int); ALTER TABLE public.owned_test OWNER TO etl_source_reader_role;" > /dev/null
psql_super -f /tmp/001a-rollback-grants-only.sql > /tmp/log-001a-owned.txt 2>&1
if [ $? -eq 0 ]; then fail "001a aurait du refuser (role proprietaire d'un objet)"; fi
assert_contains /tmp/log-001a-owned.txt "POSSEDE des objets"
psql_super -c "SELECT 1 FROM public.owned_test;" > /dev/null 2>&1 || fail "owned_test a disparu malgre le refus de 001a"
psql_super -f /tmp/001b-rollback-drop-role.sql > /tmp/log-001b-owned.txt 2>&1
if [ $? -eq 0 ]; then fail "001b aurait du refuser aussi (meme role, toujours proprietaire)"; fi
assert_contains /tmp/log-001b-owned.txt "POSSEDE encore des objets"
psql_super -c "DROP TABLE public.owned_test;" > /dev/null

echo "--- executant non-superutilisateur : postgres lui-meme (cas reel, pas un role jetable) ---"
psql_super -c "DROP ROLE IF EXISTS etl_source_reader_role;" > /dev/null
psql_super -f /tmp/002-create-role.sql > /dev/null
psql_postgres -f /tmp/001a-rollback-grants-only.sql > /tmp/log-001a-nonsuper.txt 2>&1
if [ $? -eq 0 ]; then fail "001a aurait du refuser pour postgres (non-superutilisateur, mesure reelle 05/11/2026)"; fi
assert_contains /tmp/log-001a-nonsuper.txt "doit etre execute par un superutilisateur"
psql_postgres -f /tmp/001b-rollback-drop-role.sql > /tmp/log-001b-nonsuper.txt 2>&1
if [ $? -eq 0 ]; then fail "001b aurait du refuser pour postgres aussi"; fi
assert_contains /tmp/log-001b-nonsuper.txt "doit etre execute par un superutilisateur"

echo ""
echo "=== Mutations de preuve sur 004 (chaque controle doit passer a ECHEC puis repasser a PASS, verifie par re-execution reelle) ==="
psql_super -f /tmp/001b-rollback-drop-role.sql > /dev/null 2>&1 || true
psql_super -f /tmp/002-create-role.sql > /dev/null
psql_super -f /tmp/003-grants-commit.sql > /dev/null
psql_super -c "ALTER ROLE etl_source_reader_role LOGIN PASSWORD 'standin_local_only';" > /dev/null
# vue lisible par PUBLIC (avec USAGE sur son schema) dans un second schema,
# pour le constat d'heritage (1bis) : doit rester un CONSTAT, pas un ECHEC
# du controle de perimetre explicite.
psql_super -c "CREATE SCHEMA IF NOT EXISTS other_schema; GRANT USAGE ON SCHEMA other_schema TO PUBLIC; CREATE VIEW other_schema.public_view AS SELECT 1 AS x; GRANT SELECT ON other_schema.public_view TO PUBLIC;" > /dev/null

mutate_and_check() {
  local id="$1" label="$2" setup="$3" expect_fail_pattern="$4" expect_pass_pattern="$5" teardown="$6"
  echo "--- $label ---"
  psql_super -c "$setup" > /dev/null
  psql_role -f /tmp/004-post-check-resolved.sql > "$WORKDIR/log-mut-$id.txt" 2>&1
  assert_contains "$WORKDIR/log-mut-$id.txt" "$expect_fail_pattern"
  psql_super -c "$teardown" > /dev/null
  psql_role -f /tmp/004-post-check-resolved.sql > "$WORKDIR/log-mut-$id-revert.txt" 2>&1
  assert_contains "$WORKDIR/log-mut-$id-revert.txt" "$expect_pass_pattern"
}

mutate_and_check m1 "Mutation 1 : colonne hors A5 (nom)" \
  "GRANT SELECT (nom) ON public.dim_eleves TO etl_source_reader_role;" \
  "ECHEC.*colonnes accordees EXPLICITEMENT en plus" \
  "PASS - grants explicites exactement egaux" \
  "REVOKE SELECT (nom) ON public.dim_eleves FROM etl_source_reader_role;"

echo "--- Mutation 2 : GRANT SELECT au niveau TABLE entiere ---"
psql_super -c "GRANT SELECT ON public.dim_eleves TO etl_source_reader_role;" > /dev/null
psql_role -f /tmp/004-post-check-resolved.sql > "$WORKDIR/log-mut-m2.txt" 2>&1
assert_contains "$WORKDIR/log-mut-m2.txt" "ECHEC - GRANT SELECT au niveau TABLE"
# Documente (PostgreSQL, sql-revoke.html) : REVOKE au niveau table efface
# aussi les grants colonne par colonne preexistants du meme role sur la
# meme table, meme sans rapport avec ce REVOKE. Restauration complete en
# deux temps : REVOKE la grant table-level, PUIS rejouer 003-grants.sql.
psql_super -c "REVOKE SELECT ON public.dim_eleves FROM etl_source_reader_role;" > /dev/null
psql_super -f /tmp/003-grants-commit.sql > /dev/null
psql_role -f /tmp/004-post-check-resolved.sql > "$WORKDIR/log-mut-m2-revert.txt" 2>&1
assert_contains "$WORKDIR/log-mut-m2-revert.txt" "PASS - grants explicites exactement egaux"

mutate_and_check m3 "Mutation 3 : UPDATE colonne" \
  "GRANT UPDATE (note) ON public.notes_matieres TO etl_source_reader_role;" \
  "ECHEC - droit d'ecriture colonne" \
  "PASS - aucun droit d'ecriture colonne" \
  "REVOKE UPDATE (note) ON public.notes_matieres FROM etl_source_reader_role;"
VAL=$(psql_super -t -A -c "SELECT note FROM public.notes_matieres;")
[ "$VAL" = "15.5" ] || fail "note a change pendant la mutation 3 (valeur: $VAL)"

mutate_and_check m4 "Mutation 4 : DELETE table" \
  "GRANT DELETE ON public.notes_matieres TO etl_source_reader_role;" \
  "ECHEC - DELETE/TRUNCATE" \
  "PASS - aucun droit DELETE/TRUNCATE" \
  "REVOKE DELETE ON public.notes_matieres FROM etl_source_reader_role;"

mutate_and_check m5 "Mutation 5 : CREATE herite" \
  "GRANT CREATE ON SCHEMA public TO etl_source_reader_role;" \
  "ECHEC - CREATE herite" \
  "PASS - aucun CREATE herite" \
  "REVOKE CREATE ON SCHEMA public FROM etl_source_reader_role;"

echo "--- Mutation 6 (sens inverse) : PUBLIC EXECUTE revoque sur la fonction DEFINER ---"
psql_super -c "REVOKE EXECUTE ON FUNCTION public.admin_reset_password(uuid) FROM PUBLIC;" > /dev/null
psql_role -f /tmp/004-post-check-resolved.sql > "$WORKDIR/log-mut6.txt" 2>&1
assert_contains "$WORKDIR/log-mut6.txt" "PASS - aucun EXECUTE \(ni PUBLIC ni nomme\) sur les"
psql_super -c "GRANT EXECUTE ON FUNCTION public.admin_reset_password(uuid) TO PUBLIC;" > /dev/null

echo "--- Mutation 6bis : octroi NOMME au role (pas PUBLIC) sur la fonction DEFINER - doit etre un ECHEC distinct du constat PUBLIC ---"
psql_super -c "GRANT EXECUTE ON FUNCTION public.admin_reset_password(uuid) TO etl_source_reader_role;" > /dev/null
psql_role -f /tmp/004-post-check-resolved.sql > "$WORKDIR/log-mut6bis.txt" 2>&1
assert_contains "$WORKDIR/log-mut6bis.txt" "ECHEC - EXECUTE accorde NOMMEMENT.*admin_reset_password"
# Le constat PUBLIC doit rester present EN PARALLELE - un octroi nomme
# en plus de PUBLIC ne doit pas faire disparaitre le constat PUBLIC.
assert_contains "$WORKDIR/log-mut6bis.txt" "CONSTAT - heritage PUBLIC preexistant.*admin_reset_password"
psql_super -c "REVOKE EXECUTE ON FUNCTION public.admin_reset_password(uuid) FROM etl_source_reader_role;" > /dev/null
psql_role -f /tmp/004-post-check-resolved.sql > "$WORKDIR/log-mut6bis-revert.txt" 2>&1
! grep -q "ECHEC - EXECUTE accorde NOMMEMENT" "$WORKDIR/log-mut6bis-revert.txt" || fail "l'octroi nomme devrait avoir disparu apres REVOKE"
assert_contains "$WORKDIR/log-mut6bis-revert.txt" "CONSTAT - heritage PUBLIC preexistant.*admin_reset_password"

mutate_and_check m7 "Mutation 7 : colonne de la liste d'exclusion explicite (statut_ebs)" \
  "GRANT SELECT (statut_ebs) ON public.dim_eleves TO etl_source_reader_role;" \
  "ECHEC.*liste d'exclusion explicite" \
  "PASS - aucune colonne de la liste d'exclusion explicite" \
  "REVOKE SELECT (statut_ebs) ON public.dim_eleves FROM etl_source_reader_role;"

echo "--- Constat 1bis : vue PUBLIC (avec USAGE) dans un autre schema reste un constat, PAS un echec du controle de perimetre ---"
psql_role -f /tmp/004-post-check-resolved.sql > "$WORKDIR/log-1bis.txt" 2>&1
assert_contains "$WORKDIR/log-1bis.txt" "CONSTAT.*other_schema.public_view.x"
assert_contains "$WORKDIR/log-1bis.txt" "PASS - grants explicites exactement egaux"

echo ""
echo "=== Nettoyage final ==="
psql_super -f /tmp/001a-rollback-grants-only.sql > /dev/null
psql_super -f /tmp/001b-rollback-drop-role.sql > /dev/null

echo ""
if [ "$FAILED" = "1" ]; then
  echo "=== RESULTAT : AU MOINS UNE VERIFICATION A ECHOUE - voir ECHEC DE VERIFICATION ci-dessus ==="
  exit 1
else
  echo "=== RESULTAT : TOUTES LES VERIFICATIONS ONT REUSSI ==="
  exit 0
fi
