#!/usr/bin/env bash
# AMORCAGE UNIQUE (dev local) : rattache un compte DEJA CONNECTE une fois a des
# unites. A usage exceptionnel : l'administration des perimetres doit devenir
# une FONCTION DU MODULE (dette consignee dans docs/dev/generateur-donnees-fictives.md).
#
#   bash infra/dev/rattacher-compte.sh prenom.nom@gd-gsr.com LAAYOUNE-PRIMAIRE SAFI-COLLEGE
#
# Passe par la fonction d'administration reelle grant_unit_access (ADR 0002),
# executee par edutrack_schema_owner : le journal d'audit est alimente. Le
# superutilisateur local ne sert qu'a retrouver l'identifiant par courriel
# (RLS self_only : l'operateur ne peut pas lire `users`).
set -eu
[ $# -ge 2 ] || { echo "usage: $0 <courriel> <code-unite> [<code-unite> ...]" >&2; exit 2; }
email="$1"; shift
DB=edutrack-dev-base-applicative
su()  { docker exec -e PGPASSWORD=edutrack_super_dev_local_only $DB psql -U edutrack_super_dev -d edutrack_dev -Atqc "$1"; }
own() { docker exec -e PGPASSWORD=schema_owner_dev_local_only $DB psql -U edutrack_schema_owner -d edutrack_dev -Atqc "$1"; }
case "$email" in *"'"*) echo "courriel invalide" >&2; exit 2;; esac
uid=$(su "select id from users where email = '$email'")
[ -n "$uid" ] || { echo "REFUS : aucun compte pour $email - connectez-vous d'abord une fois au portail." >&2; exit 1; }
for code in "$@"; do
  case "$code" in *[!A-Z_-]*) echo "code d'unite invalide : $code" >&2; exit 2;; esac
  unit=$(su "select id from units where code = '$code'")
  [ -n "$unit" ] || { echo "REFUS : unite inconnue : $code" >&2; exit 1; }
  own "select grant_unit_access('$uid', '$unit')"
  echo "rattache : $email -> $code"
done
echo "perimetre actuel : $(su "select string_agg(u.code, ', ' order by u.code) from user_unit_grants g join units u on u.id=g.unit_id where g.user_id='$uid'")"
