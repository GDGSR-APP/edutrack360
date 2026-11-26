-- Reproduit la topologie REELLE mesuree sur la source le 05/11/2026
-- (confirmee par le directeur de projet) : le role `postgres` n'est PAS
-- superutilisateur (rolsuper = f) ; seul `supabase_admin` l'est. A
-- executer UNE FOIS, juste apres le demarrage du conteneur, pendant que
-- `postgres` est encore superutilisateur (etat de demarrage par defaut de
-- l'image officielle) - cette fenetre sert UNIQUEMENT a creer
-- supabase_admin et a retirer ensuite le superutilisateur a `postgres`.
CREATE ROLE supabase_admin LOGIN SUPERUSER PASSWORD 'standin_local_only_admin';
ALTER ROLE postgres NOSUPERUSER;
