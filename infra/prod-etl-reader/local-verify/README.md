# Verification locale de infra/prod-etl-reader/

Reproduit l'execution des 5 scripts reels (`002-create-role.sql`,
`003-grants.sql`, `004-post-check.sql`, `001a-rollback-grants-only.sql`,
`001b-rollback-drop-role.sql`) contre un conteneur PostgreSQL 15 jetable,
avec :

- `000a-setup-admin-roles.sql` : reproduit la topologie reelle mesuree
  par le directeur de projet (05/11/2026) - `postgres` NOSUPERUSER,
  `supabase_admin` SUPERUSER. Toutes les operations de jour 1/jour 2/
  rollback s'executent comme `supabase_admin` ; `postgres` sert de cas
  de test reel pour le garde-fou superutilisateur.
- `000-setup-standin-source.sql` : gabarit de source synthetique,
  EXECUTE COMME `postgres` (proprietaire des tables, comme sur la
  source reelle), qui reproduit les traits mesures le 23/11/2026 sur la
  vraie source (`docs/phase0/signalement-etat-source.md`).

`column-map.sed` traduit les `<PLACEHOLDER>` des fichiers reels vers les
noms du gabarit (`public.students`, `public.grades`, etc.) - **ce mapping
est propre au gabarit de test, PAS la cartographie A5 reelle**, qui reste a
obtenir du directeur de projet (section 0 du dossier). `run.sh` copie les
fichiers REELS (jamais une variante ecrite a la main), applique ce sed, et
execute la sequence complete, y compris les mutations de preuve.

Aucune donnee reelle. Conteneur et donnees detruits a la fin de chaque
execution (`docker rm -f`). Ne necessite ni n'etablit de connexion a la
production.

Executer : `bash run.sh` depuis ce dossier.
