#!/usr/bin/env bash
# AMORCAGE UNIQUE (dev local) : donne le role admin_fonctionnel_central a un compte DEJA CONNECTE une fois.
# Le role est DISTINCT du perimetre (infra/dev/rattacher-compte.sh) : un administrateur a les deux, un directeur n'a que
# le perimetre. Passe par la fonction d'administration reelle grant_user_role (ADR 0004), executee par
# edutrack_schema_owner (aucun droit direct sur user_roles) : le journal role_audit_log est alimente.
#
#   bash infra/dev/donner-role-admin.sh prenom.nom@gd-gsr.com
set -eu
[ $# -eq 1 ] || { echo "usage: $0 <courriel>" >&2; exit 2; }
email="$1"
DB=edutrack-dev-base-applicative
su()  { docker exec -e PGPASSWORD=edutrack_super_dev_local_only $DB psql -U edutrack_super_dev -d edutrack_dev -Atqc "$1"; }
own() { docker exec -e PGPASSWORD=schema_owner_dev_local_only $DB psql -U edutrack_schema_owner -d edutrack_dev -Atqc "$1"; }
case "$email" in *"'"*) echo "courriel invalide" >&2; exit 2;; esac
uid=$(su "select id from users where email = '$email'")
[ -n "$uid" ] || { echo "REFUS : aucun compte pour $email - connectez-vous d'abord une fois au portail." >&2; exit 1; }
own "select grant_user_role('$uid', 'admin_fonctionnel_central', '$uid')"
echo "role donne : $email -> admin_fonctionnel_central"
echo "roles actuels : $(su "select string_agg(role, ', ') from user_roles where user_id='$uid'")"
