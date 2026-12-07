#!/usr/bin/env bash
# Verifie l'environnement de dev local (infra/dev/docker-compose.dev.yml) :
#   Partie 1 - les migrations sont toutes passees
#   Partie 2 - l'isolation reproduit la topologie a quatre reseaux
# Lecture seule. Local uniquement. Code de sortie 0 = tout conforme.
# Chaque test d'ISOLATION (negatif) est precede d'un temoin positif : une
# cible morte donnerait le meme resultat qu'une isolation reussie.
set -u
cd "$(dirname "$0")/../.." || exit 2
export MSYS_NO_PATHCONV=1

DB=edutrack-dev-base-applicative
ST=edutrack-dev-store-pseudonymisation
N_PORTAIL=edutrack_dev_portail_net
N_APP=edutrack_dev_app_net
N_ETL=edutrack_dev_etl_net
N_STORE=edutrack_dev_store_net
IMG=postgres:17-alpine
ok=0; ko=0
pass() { echo "  [OK]   $1"; ok=$((ok+1)); }
fail() { echo "  [ECHEC] $1"; ko=$((ko+1)); }
check() { if [ "$2" = "$3" ]; then pass "$1"; else fail "$1 (attendu '$3', obtenu '$2')"; fi; }
psql_db() { docker exec -e PGPASSWORD=edutrack_super_dev_local_only $DB psql -U edutrack_super_dev -d edutrack_dev -Atc "$1" 2>&1; }
psql_st() { docker exec -e PGPASSWORD=pseudonym_super_dev_local_only $ST psql -U pseudonym_super_dev -d edutrack_pseudonym_dev -Atc "$1" 2>&1; }
# Sonde ephemere sur UN seul reseau : pg_isready vers une IP:5432.
sonde() { docker run --rm --network "$1" $IMG pg_isready -h "$2" -p 5432 -t 3 >/dev/null 2>&1 && echo joignable || echo injoignable; }
ip_of() { docker inspect -f "{{(index .NetworkSettings.Networks \"$2\").IPAddress}}" "$1" 2>/dev/null; }
# Sortie vers internet depuis un reseau (TCP 1.1.1.1:443).
sortie() { docker run --rm --network "$1" $IMG sh -c 'nc -z -w 3 1.1.1.1 443' >/dev/null 2>&1 && echo oui || echo non; }

echo "=== PARTIE 1 - Migrations ==="
attendu=$(ls migrations/*.cjs | wc -l | tr -d ' ')
passees=$(psql_db "select count(*) from pgmigrations")
check "migrations passees = fichiers du depot ($attendu)" "$passees" "$attendu"
dernier_fichier=$(ls migrations/*.cjs | sed 's#.*/##; s#\.cjs$##' | sort | tail -1)
check "derniere migration appliquee = $dernier_fichier" "$(psql_db "select name from pgmigrations order by name desc limit 1")" "$dernier_fichier"
manquantes=0
for f in $(ls migrations/*.cjs | sed 's#.*/##; s#\.cjs$##'); do
  [ "$(psql_db "select count(*) from pgmigrations where name='$f'")" = "1" ] || { fail "migration absente : $f"; manquantes=1; }
done
[ $manquantes = 0 ] && pass "chaque fichier de migrations/ est enregistre exactement une fois"
# Meme critere que tests/deny/meta-rls-coverage.test.js : toute table a unit_id a la RLS activee ET forcee.
check "tables a unit_id sans RLS forcee = 0"   "$(psql_db "select count(*) from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attname='unit_id' where c.relkind='r' and c.relnamespace='public'::regnamespace and (not c.relrowsecurity or not c.relforcerowsecurity)")" 0
# PAS de liste ecrite a la main (elle declenchait une fausse alerte a chaque table ajoutee) : le critere ci-dessus derive du catalogue.
# Garde-fou de la detection : il existe au moins une table a unit_id (sinon le controle precedent passerait a vide).
check "tables a unit_id + RLS forcee : au moins une (la detection voit quelque chose)"   "$(psql_db "select (count(*) > 0)::text from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attname='unit_id' where c.relkind='r' and c.relnamespace='public'::regnamespace and c.relrowsecurity and c.relforcerowsecurity")"   "true"
check "store : table student_code_mapping presente" "$(psql_st "select count(*) from information_schema.tables where table_name='student_code_mapping'")" 1
check "store : fonction get_or_create_student_code presente" "$(psql_st "select count(*) from pg_proc where proname='get_or_create_student_code'")" 1
check "conteneurs de taches uniques termines avec code 0" \
  "$(for c in edutrack-dev-init-roles edutrack-dev-init-store edutrack-dev-migrations; do docker inspect -f '{{.State.ExitCode}}' $c; done | tr '\n' ' ')" "0 0 0 "

echo "=== PARTIE 2 - Isolation / topologie a quatre reseaux ==="
echo "-- 2.1 Proprietes des reseaux"
for n in "$N_PORTAIL:false" "$N_APP:true" "$N_ETL:false" "$N_STORE:true"; do
  check "reseau ${n%%:*} internal=${n##*:}" "$(docker network inspect -f '{{.Internal}}' "${n%%:*}" 2>&1)" "${n##*:}"
done
echo "-- 2.2 Appartenance des conteneurs"
check "base applicative : sur reseau-base-applicative SEUL" "$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' $DB)" "$N_APP "
check "store : sur reseau-store SEUL" "$(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' $ST)" "$N_STORE "
echo "-- 2.3 Aucun port publie vers l'hote"
for c in $DB $ST; do check "$c : aucun port publie" "$(docker inspect -f '{{len .NetworkSettings.Ports}}:{{range $p,$b := .NetworkSettings.Ports}}{{if $b}}publie{{end}}{{end}}' $c)" "1:"; done
echo "-- 2.4 Joignabilite (temoin positif, puis tests negatifs) - sondes ephemeres, un seul reseau chacune"
IP_DB=$(ip_of $DB $N_APP); IP_ST=$(ip_of $ST $N_STORE)
check "temoin : sonde sur app_net -> base applicative" "$(sonde $N_APP $IP_DB)" joignable
check "temoin : sonde sur store_net -> store" "$(sonde $N_STORE $IP_ST)" joignable
check "portail seul -> base applicative : bloque" "$(sonde $N_PORTAIL $IP_DB)" injoignable
check "portail seul -> store : bloque" "$(sonde $N_PORTAIL $IP_ST)" injoignable
check "etl seul -> base applicative : bloque" "$(sonde $N_ETL $IP_DB)" injoignable
check "etl seul -> store : bloque" "$(sonde $N_ETL $IP_ST)" injoignable
check "app_net seul -> store : bloque" "$(sonde $N_APP $IP_ST)" injoignable
check "store_net seul -> base applicative : bloque" "$(sonde $N_STORE $IP_DB)" injoignable
echo "-- 2.5 Sortie internet (temoin : portail et etl sortent ; app et store non)"
check "temoin : portail_net sort vers internet" "$(sortie $N_PORTAIL)" oui
check "temoin : etl_net sort vers internet" "$(sortie $N_ETL)" oui
check "app_net : aucune sortie" "$(sortie $N_APP)" non
check "store_net : aucune sortie" "$(sortie $N_STORE)" non
echo "-- 2.6 Isolation par les roles"
check "store : le role app_role n'existe PAS" "$(psql_st "select count(*) from pg_roles where rolname='app_role'")" 0
check "base applicative : le role pseudonym_store_role n'existe PAS" "$(psql_db "select count(*) from pg_roles where rolname='pseudonym_store_role'")" 0
check "base applicative : app_role n'a aucun grant sur une TABLE (A1 ; les vues sont permises)" "$(psql_db "select count(*) from information_schema.role_table_grants tp join pg_class c on c.relname=tp.table_name and c.relnamespace='public'::regnamespace where tp.grantee='app_role' and tp.table_schema='public' and c.relkind='r'")" 0

echo
echo "Resultat : $ok conformes, $ko ecarts."
[ $ko = 0 ]
