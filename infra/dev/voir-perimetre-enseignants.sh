#!/usr/bin/env bash
# DEMONSTRATION (dev local, lecture seule) : l'enseignant du referentiel SANS AFFECTATION reste invisible a un directeur a travers
# les vues de perimetre, et visible de l'administrateur fonctionnel central. Rien n'est ecrit (transactions annulees).
# Aucun ecran ne liste les enseignants : ce script lit les MEMES vues que le portail (v_teachers), sous le role app_role.
#
#   bash infra/dev/voir-perimetre-enseignants.sh prenom.nom@gd-gsr.com
set -eu
[ $# -eq 1 ] || { echo "usage: $0 <courriel-administrateur>" >&2; exit 2; }
email="$1"
case "$email" in *"'"*) echo "courriel invalide" >&2; exit 2;; esac
DB=edutrack-dev-base-applicative
su() { docker exec -e PGPASSWORD=edutrack_super_dev_local_only $DB psql -U edutrack_super_dev -d edutrack_dev -Atqc "$1"; }
uid=$(su "select id from users where email = '$email'")
[ -n "$uid" ] || { echo "REFUS : aucun compte pour $email - connectez-vous d'abord une fois au portail." >&2; exit 1; }
units=$(su "select string_agg(unit_id::text, ',') from user_unit_grants where user_id = '$uid'")
[ -n "$units" ] || { echo "REFUS : ce compte n'a aucune unite (rattacher-compte.sh)." >&2; exit 1; }
sans=$(su "select matricule from teachers t where not exists (select 1 from teacher_assignments a where a.teacher_id = t.id) order by matricule")
[ -n "$sans" ] || { echo "REFUS : tous les enseignants ont deja une affectation (charger le referentiel sans importer toutes les unites)." >&2; exit 1; }
liste=$(echo "$sans" | sed "s/.*/'&'/" | paste -sd, -)
echo "Enseignants du referentiel sans AUCUNE affectation : $(echo "$sans" | wc -l) ($(echo "$sans" | head -3 | tr '\n' ' '))"
echo "Perimetre du compte : $(su "select string_agg(u.code, ', ' order by u.code) from units u where u.id::text = any(string_to_array('$units', ','))")"
echo
lire() { # $1 = identite, $2 = libelle
  su "begin; set local role app_role; select set_config('app.current_user_id', '$1', true) is not null; select set_config('app.current_unit_ids', '$units', true) is not null;
      select '$2: ' || count(*) || ' enseignant(s) visible(s) dans v_teachers, dont ' || count(*) filter (where matricule in ($liste)) || ' sans affectation' from v_teachers; rollback;" | grep ':'
}
lire "$uid" "ADMINISTRATEUR (role admin_fonctionnel_central) "
# un directeur : meme perimetre, AUCUN role -> n'a que la vue de perimetre ; identite fictive jetable, jamais creee
lire "00000000-0000-0000-0000-00000000d1d1" "DIRECTEUR (meme perimetre, sans role)              "
echo
echo "Attendu : l'administrateur voit TOUT le referentiel (sans affectation compris) ; le directeur ne voit que les enseignants affectes"
echo "dans son perimetre, donc 0 enseignant sans affectation. Decision : un enseignant sans affectation n'a aucune unite a laquelle"
echo "le rattacher, donc aucun perimetre ne le voit ; seul l'administrateur central le voit, pour corriger le referentiel."
