#!/usr/bin/env bash
# AMORCAGE (dev local) : publie le referentiel d'observation (docs/referentiel/referentiel-gdgsr-v1.json) par la fonction reelle
# publish_observation_referentiel, sous le superutilisateur de dev (acte d'administration : app_role n'a pas ce droit).
# Une version est IMMUABLE : republier le meme code est refuse (message clair, aucun effet).
# Ce script est une instance du motif « l'administration n'a pas d'interface » (docs/dev/generateur-donnees-fictives.md).
#   bash infra/dev/publier-referentiel-observation.sh [fichier.json]
set -eu
json="${1:-docs/referentiel/referentiel-gdgsr-v1.json}"
[ -f "$json" ] || { echo "REFUS : fichier introuvable : $json" >&2; exit 1; }
DB=edutrack-dev-base-applicative
psqlsu() { docker exec -i -e PGPASSWORD=edutrack_super_dev_local_only $DB psql -U edutrack_super_dev -d edutrack_dev -v ON_ERROR_STOP=1 -Atq "$@"; }
code=$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).version.code)' "$json")
deja=$(psqlsu -c "select count(*) from observation_referentiel_versions where code = \$q\$${code}\$q\$")
[ "$deja" = "0" ] || { echo "version $code deja publiee (immuable) : rien a faire." ; exit 0; }
{ printf 'select publish_observation_referentiel($j$'; cat "$json"; printf '$j$::jsonb);\n'; } | psqlsu >/dev/null \
  || { echo "REFUS : la base a refuse la publication." >&2; exit 1; }
echo "version $code publiee : $(psqlsu -c 'select count(*) from observation_indicateurs') indicateurs."
