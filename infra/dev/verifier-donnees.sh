#!/usr/bin/env bash
# Verifie, DANS LA BASE DE DEV, que les donnees fictives et leurs cas limites
# sont bien presents. Lecture seule. Code de sortie 0 = tout present.
# Les cas limites sont recherches par leur FORME dans les donnees (pas par
# les identifiants du manifeste) : on prouve que l'ecran les verra.
set -u
cd "$(dirname "$0")/../.." || exit 2
DB=edutrack-dev-base-applicative
ok=0; ko=0
q() { docker exec -e PGPASSWORD=edutrack_super_dev_local_only $DB psql -U edutrack_super_dev -d edutrack_dev -Atc "$1" 2>&1; }
check() { if [ "$2" = "$3" ]; then echo "  [OK]   $1 ($2)"; ok=$((ok+1)); else echo "  [ECHEC] $1 (attendu '$3', obtenu '$2')"; ko=$((ko+1)); fi; }
atleast() { if [ "$2" -ge "$3" ] 2>/dev/null; then echo "  [OK]   $1 ($2)"; ok=$((ok+1)); else echo "  [ECHEC] $1 (attendu >= $3, obtenu '$2')"; ko=$((ko+1)); fi; }

echo "=== Structure ==="
check "unites" "$(q "select count(*) from units")" 13
check "niveaux = les 9 reels" "$(q "select string_agg(code, ',' order by code) from levels")" "1AC,1BAC,2AC,2BAC,3AC,4AP,5AP,6AP,TC"
check "periodes : S1 et S2 dans chaque unite" "$(q "select count(*) from (select unit_id from periods group by unit_id having array_agg(code order by code)=array['S1','S2']) t")" 13
check "echelles : primaire 10 seulement" "$(q "select string_agg(distinct g.grade_scale::text, ',') from grades g join units u on u.id=g.unit_id where u.code like '%-PRIMAIRE'")" 10
check "echelles : college+lycee 20 seulement" "$(q "select string_agg(distinct g.grade_scale::text, ',') from grades g join units u on u.id=g.unit_id where u.code not like '%-PRIMAIRE'")" 20
check "aucune note hors de [0, echelle]" "$(q "select count(*) from grades where grade_value<0 or grade_value>grade_scale")" 0
check "moyennes generales (average_kind='general', subject_id NULL)" "$(q "select (count(*)>0)::text from student_averages where average_kind='general' and subject_id is null")" true
echo "=== Cas limites ==="
atleast "classes a effectif <= 3 eleves" "$(q "select count(*) from (select class_id from grades group by class_id having count(distinct student_code)<=3) t")" 13
atleast "eleves arrives au S2 (lignes en S2, aucune en S1)" "$(q "select count(*) from (select student_code from grades group by student_code having bool_and(period_id in (select id from periods where code='S2'))) t")" 13
atleast "eleves partis apres S1 (lignes en S1, aucune en S2)" "$(q "select count(*) from (select student_code from grades group by student_code having bool_and(period_id in (select id from periods where code='S1'))) t")" 13
atleast "eleves a notes manquantes (moins de matieres que le max de leur classe/periode)" "$(q "with c as (select student_code,class_id,period_id,count(*) n from grades group by 1,2,3), m as (select class_id,period_id,max(n) mx from c group by 1,2) select count(*) from c join m using(class_id,period_id) where c.n<m.mx and c.n>0 and c.student_code in (select student_code from grades group by student_code having count(distinct period_id)=2)")" 13
atleast "zero : notes valant exactement 0 (en lycee)" "$(q "select count(*) from grades g join units u on u.id=g.unit_id where g.grade_value=0 and u.code like '%-LYCEE'")" 4
atleast "zero : moyennes de matiere valant exactement 0" "$(q "select count(*) from student_averages where average_kind='subject' and average_value=0")" 4
check "eleve present dans DEUX unites (transfert inter-unites)" "$(q "select count(*) from (select student_code from grades group by student_code having count(distinct unit_id)>1) t")" 1
echo "=== Canevas d'affectations (classeurs .xlsx, hors base) ==="
check "un classeur d'affectations par unite (.xlsx)" "$(ls infra/dev/sortie/affectations/*.xlsx 2>/dev/null | wc -l | tr -d ' ')" 13
check "aucun ancien CSV d'affectations" "$(ls infra/dev/sortie/affectations/*.csv infra/dev/sortie/affectations.csv 2>/dev/null | wc -l | tr -d ' ')" 0
check "classeurs reconstruits (structure, valeurs collees, hors zone, un par motif)" "$(ls infra/dev/sortie/affectations-reconstruits/*.xlsx 2>/dev/null | wc -l | tr -d ' ')" 28
# Un .xlsx est une archive zip : les trois onglets doivent y etre (verification sans bibliotheque Excel).
ko_zip=$(MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd -W 2>/dev/null || pwd)/infra/dev/sortie/affectations:/d:ro" alpine sh -c 'k=0; for f in /d/*.xlsx; do n=$(unzip -l "$f" | grep -cE "xl/worksheets/sheet[0-9]+[.]xml$"); [ "$n" = 3 ] || k=$((k+1)); done; echo $k')
check "chaque classeur contient 3 onglets (Consignes, Affectations, Listes)" "$ko_zip" 0
check "referentiel des enseignants fictif (en-tete a 8 colonnes)" "$(head -1 infra/dev/sortie/referentiel-enseignants.csv | awk -F';' '{print NF}')" 8
check "referentiel : un enseignant sans affectation + un enseignant dans deux unites (cas limites)" "$(grep -c -E '"enseignant_sans_affectation"|"enseignant_deux_unites"' infra/dev/sortie/cas-limites.json)" 2
check "referentiel : uniquement des identites fictives" "$(tail -n +2 infra/dev/sortie/referentiel-enseignants.csv | cut -d';' -f1 | grep -vc '^FICT-')" 0
echo "=== Alias d'import (sans eux, l'import rejette TOUT fichier legitime : « etablissement inconnu ») ==="
check "chaque unite a ses 3 alias (canevas, dim_classes, dim_etablissement)" "$(q "select count(*) from units u where (select count(distinct a.source) from import_unit_aliases a where a.unit_id=u.id) <> 3")" 0
# libelles lus DANS les 13 classeurs (meme analyseur que l'ecran), puis resolus par la fonction reelle, sous app_role, perimetre = toutes les unites
libelles=$(node infra/dev/libelles-canevas.mjs 2>/dev/null)
check "libelles distincts lus dans les classeurs = nombre d'unites" "$(echo "$libelles" | grep -c .)" "$(q "select count(*) from units")"
arr=$(echo "$libelles" | sed "s/'/''/g; s/.*/'&'/" | paste -sd, -)
check "resolve_import_unit reconnait chaque libelle du canevas (sous app_role)" "$(q "begin; select set_config('app.current_unit_ids', (select string_agg(id::text, ',') from units), true) is not null; select set_config('app.current_user_id', '00000000-0000-0000-0000-00000000a11a', true) is not null; set local role app_role; select count(*) filter (where resolve_import_unit(l) is not null) from unnest(array[$arr]) l; rollback;" | grep -E "^[0-9]+$" | tail -1)" "$(echo "$libelles" | grep -c .)"
echo "=== Fictif ==="
check "aucune colonne nominative dans grades/student_averages" "$(q "select count(*) from information_schema.columns where table_name in ('grades','student_averages') and column_name ~ '(nom|name|massar|prenom|birth|naissance)'")" 0
check "etl_load_runs vide (rien n'a transite par l'ETL)" "$(q "select count(*) from etl_load_runs")" 0
echo; echo "Resultat : $ok conformes, $ko ecarts."; [ $ko = 0 ]
