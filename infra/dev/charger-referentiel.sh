#!/usr/bin/env bash
# AMORCAGE (dev local) : charge le referentiel des enseignants (FICTIF) par la fonction reelle load_teacher_referentiel,
# sous l'identite d'un administrateur fonctionnel central (la fonction verifie le role elle-meme : acces refuse sinon).
# Le format du fichier n'est connu que de l'adaptateur (src/referentiel/adaptateur.ts, PROVISOIRE).
# L'import d'affectations ne cree jamais d'enseignant : charger le referentiel AVANT.
#
#   bash infra/dev/charger-referentiel.sh prenom.nom@gd-gsr.com [fichier.csv]
#   (defaut : infra/dev/sortie/referentiel-enseignants.csv, produit par le generateur)
set -eu
[ $# -ge 1 ] || { echo "usage: $0 <courriel-admin> [fichier.csv]" >&2; exit 2; }
email="$1"; csv="${2:-infra/dev/sortie/referentiel-enseignants.csv}"
DB=edutrack-dev-base-applicative
su() { docker exec -e PGPASSWORD=edutrack_super_dev_local_only $DB psql -U edutrack_super_dev -d edutrack_dev -Atqc "$1"; }
case "$email" in *"'"*) echo "courriel invalide" >&2; exit 2;; esac
[ -f "$csv" ] || { echo "REFUS : fichier introuvable : $csv (lancer le generateur)" >&2; exit 1; }
uid=$(su "select id from users where email = '$email'")
[ -n "$uid" ] || { echo "REFUS : aucun compte pour $email - connectez-vous d'abord une fois au portail." >&2; exit 1; }
# l'adaptateur d'abord : en cas d'erreur de format, RIEN n'est envoye a la base et le script echoue (jamais de chargement partiel)
sql=$(node infra/dev/referentiel-vers-sql.mjs "$csv" "$uid") || { echo "REFUS : fichier referentiel invalide (voir les lignes ci-dessus)." >&2; exit 1; }
rapport=$(echo "$sql" | docker exec -i -e PGPASSWORD=edutrack_super_dev_local_only $DB psql -U edutrack_super_dev -d edutrack_dev -v ON_ERROR_STOP=1 -Atq) \
  || { echo "REFUS : la base a refuse le chargement (role admin_fonctionnel_central manquant ? voir donner-role-admin.sh)." >&2; exit 1; }
echo "$rapport" | grep '^{' || true
echo "enseignants au referentiel : $(su "select count(*) from teachers")"
