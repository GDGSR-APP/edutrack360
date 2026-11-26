-- Jour 1 : creation du role de lecture dedie, SANS AUCUN DROIT.
-- A executer SOUS `supabase_admin` SUR LA BASE SOURCE - mesure par le
-- directeur de projet le 05/11/2026 : `postgres` n'est PAS
-- superutilisateur sur cette instance (rolsuper = f), seul
-- `supabase_admin` l'est. Connexion SQL directe dans le conteneur, pas
-- par le chemin habituel de l'application (qui passe vraisemblablement
-- par `postgres` ou un pooler). Aucun placeholder dans ce fichier : il
-- ne depend pas de la cartographie A5 (section 0 du dossier
-- docs/phase7/dossier-role-lecture-production.md) et peut etre verifie
-- localement tel quel, avant meme que cette cartographie existe.
--
-- Mot de passe : NON pris par variable -v (contrairement a
-- infra/bootstrap-roles.sql, qui ne gere que des mots de passe de test
-- locaux, jetables). Un mot de passe de PRODUCTION ne doit pas transiter
-- par l'historique shell ni la liste des processus. Utiliser \password
-- (meta-commande psql interactive, sans echo) - mais PAS immediatement
-- apres ce script : GRANT ne requiert pas que le beneficiaire ait LOGIN,
-- donc le role reste NOLOGIN pendant tout le jour 2 jusqu'a juste avant
-- 004-post-check.sql (apres 003-grants.sql), qui est le premier moment ou
-- quelqu'un a besoin de se connecter comme lui. Voir le commentaire plus
-- bas, dans le bloc de creation.

\set ON_ERROR_STOP on

BEGIN;

  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'etl_source_reader_role') AS exists \gset
  \if :exists
    \echo 'etl_source_reader_role existe deja - ce script ne le recree pas. Verifier manuellement son etat avant de continuer.'
  \else
    CREATE ROLE etl_source_reader_role
      NOLOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOREPLICATION
      NOBYPASSRLS
      CONNECTION LIMIT 5;
    -- NOLOGIN ici volontairement. GRANT ne requiert PAS que le beneficiaire
    -- ait LOGIN - l'ordre jour 2 est donc : 003-grants.sql (role toujours
    -- NOLOGIN) -> activer LOGIN + poser le mot de passe -> 004-post-check.sql
    -- (qui a besoin de se connecter comme le role). Activer LOGIN seulement
    -- a ce moment-la, pas avant :
    --   ALTER ROLE etl_source_reader_role LOGIN;
    --   \password etl_source_reader_role
  \endif

COMMIT;

-- Controle jour 1 : le role existe, n'a NI LOGIN ni aucun droit au-dela de
-- ses attributs par defaut (pas de grant table/colonne/fonction).
--
-- SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
-- FROM pg_roles WHERE rolname = 'etl_source_reader_role';
-- SELECT * FROM information_schema.table_privileges WHERE grantee = 'etl_source_reader_role';
-- SELECT * FROM information_schema.column_privileges WHERE grantee = 'etl_source_reader_role';
