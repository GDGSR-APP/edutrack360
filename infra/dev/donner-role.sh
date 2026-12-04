#!/usr/bin/env bash
# AMORCAGE (dev local) : donne un role applicatif a un compte DEJA CONNECTE une fois. Meme voie que donner-role-admin.sh :
# la fonction d'administration reelle grant_user_role (ADR 0004), executee par edutrack_schema_owner ; role_audit_log alimente.
# Le role est DISTINCT du perimetre (infra/dev/rattacher-compte.sh) : une observation n'est visible que par son auteur et par
# la direction pedagogique / la cellule centrale DANS LEUR PERIMETRE d'unites.
# Ce script est une instance du motif « l'administration n'a pas d'interface » (docs/dev/generateur-donnees-fictives.md).
#
#   bash infra/dev/donner-role.sh prenom.nom@gd-gsr.com evaluateur|direction_pedagogique|cellule_centrale
set -eu
[ $# -eq 2 ] || { echo "usage: $0 <courriel> evaluateur|direction_pedagogique|cellule_centrale" >&2; exit 2; }
email="$1"; role="$2"
case "$role" in evaluateur|direction_pedagogique|cellule_centrale) ;; *) echo "role inconnu : $role (admin_fonctionnel_central : donner-role-admin.sh)" >&2; exit 2;; esac
DB=edutrack-dev-base-applicative
su()  { docker exec -e PGPASSWORD=edutrack_super_dev_local_only $DB psql -U edutrack_super_dev -d edutrack_dev -Atqc "$1"; }
own() { docker exec -e PGPASSWORD=schema_owner_dev_local_only $DB psql -U edutrack_schema_owner -d edutrack_dev -Atqc "$1"; }
case "$email" in *"'"*) echo "courriel invalide" >&2; exit 2;; esac
uid=$(su "select id from users where email = '$email'")
[ -n "$uid" ] || { echo "REFUS : aucun compte pour $email - connectez-vous d'abord une fois au portail." >&2; exit 1; }
own "select grant_user_role('$uid', '$role', '$uid')" >/dev/null
echo "role donne : $email -> $role"
echo "roles actuels : $(su "select string_agg(role, ', ') from user_roles where user_id='$uid'")"
