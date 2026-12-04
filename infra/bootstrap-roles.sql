-- Bootstrap des roles Postgres pour EduTrack360.
-- A executer UNE FOIS, par un superutilisateur (ou un role avec CREATEROLE),
-- separement du pipeline de migrations node-pg-migrate (qui tourne sous
-- edutrack_schema_owner et n'a pas CREATEROLE).
-- Idempotent : peut etre rejoue sans erreur si les roles existent deja.
--
-- Mots de passe : places via \set en ligne de commande (psql -v) ou par un
-- outil de gestion de secrets - JAMAIS en clair dans ce fichier, qui est
-- versionne.
--
-- Note : la substitution de variables psql (:'var') ne traverse PAS un bloc
-- PL/pgSQL entre $$ ... $$ (observe a l'execution). L'idempotence est donc
-- geree ici par les meta-commandes psql \gset / \if, pas par un DO $$ bloc.

SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'edutrack_schema_owner') AS exists \gset
\if :exists
  \echo 'edutrack_schema_owner existe deja, ignore.'
\else
  CREATE ROLE edutrack_schema_owner LOGIN PASSWORD :'schema_owner_password';
\endif

-- A1 : app_role ne recoit et ne recevra jamais de GRANT table direct.
-- Uniquement EXECUTE sur les fonctions/vues security_invoker (Phase 2).
SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_role') AS exists \gset
\if :exists
  \echo 'app_role existe deja, ignore.'
\else
  CREATE ROLE app_role LOGIN PASSWORD :'app_role_password';
\endif

-- Ecrit dans la base applicative via des fonctions de chargement dediees
-- (Phase 7), jamais de GRANT table direct non plus.
SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'etl_loader_role') AS exists \gset
\if :exists
  \echo 'etl_loader_role existe deja, ignore.'
\else
  CREATE ROLE etl_loader_role LOGIN PASSWORD :'etl_loader_role_password';
\endif

-- Role de TEST UNIQUEMENT. Jamais deploye en production, jamais dans
-- .env.example. Sert a valider que les policies RLS filtrent bien par
-- unite, independamment de la verification A1 (zero grant) sur app_role.
SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'test_rls_probe') AS exists \gset
\if :exists
  \echo 'test_rls_probe existe deja, ignore.'
\else
  CREATE ROLE test_rls_probe LOGIN PASSWORD :'test_rls_probe_password';
\endif

-- etl_source_reader_role n'est PAS cree ici : il vit sur la base SOURCE,
-- pas sur la base applicative, et seulement apres l'autorisation ecrite
-- (Phase 0, porte bloquante). Voir docs/phase0/autorisation-etl-source-lecture.md.

-- Ajoute en Phase 3, suite a un echec reel (docs/phase3/notes-phase3.md) :
-- edutrack_schema_owner n'a PAS BYPASSRLS, et FORCE ROW LEVEL SECURITY sur
-- `users` s'applique donc aussi a lui. La fonction find_or_create_user
-- (migration 10) doit pouvoir inserer un utilisateur qui n'existe pas
-- encore - avant que app.current_user_id existe - ce que la policy
-- self_only interdit structurellement, meme au proprietaire. Role NOLOGIN
-- (ne se connecte jamais, n'apparait dans aucune chaine de connexion),
-- BYPASSRLS, dont le seul usage est d'etre proprietaire de cette fonction.
-- Aucun mot de passe : LOGIN non accorde.
SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'auth_bootstrap_owner') AS exists \gset
\if :exists
  \echo 'auth_bootstrap_owner existe deja, ignore.'
\else
  CREATE ROLE auth_bootstrap_owner NOLOGIN BYPASSRLS;
  GRANT auth_bootstrap_owner TO edutrack_schema_owner WITH INHERIT FALSE;
\endif

-- PG15+ restreint CREATE sur le schema public au proprietaire de la base par
-- defaut - sans ceci, la toute premiere migration echoue avec "permission
-- denied for schema public" (trouvaille empirique, Phase 1, jamais consignee
-- ici jusqu'a present - gap corrige en Phase 3). GRANT est idempotent par
-- nature, pas besoin de \if.
-- auth_bootstrap_owner en a aussi besoin : ALTER FUNCTION ... OWNER TO exige
-- que le NOUVEAU proprietaire ait CREATE sur le schema, pas seulement
-- l'ancien (echec reproduit empiriquement en Phase 3, voir
-- docs/phase3/notes-phase3.md).
GRANT CREATE ON SCHEMA public TO edutrack_schema_owner;
GRANT CREATE ON SCHEMA public TO auth_bootstrap_owner;

-- Ajoute en Phase 4, meme cause mecanique que auth_bootstrap_owner
-- (docs/phase4/notes-phase4.md) : edutrack_schema_owner n'a pas
-- BYPASSRLS, donc FORCE ROW LEVEL SECURITY + self_only sur users ET
-- user_unit_grants l'empeche d'administrer un grant pour un AUTRE
-- utilisateur que lui-meme - "administre a la main" (A4) n'avait aucun
-- chemin d'execution reel sans ceci. Role NOLOGIN, BYPASSRLS, dont le
-- seul usage est de posseder grant_unit_access/revoke_unit_access/
-- list_user_unit_grants (migration 11). PAS auth_bootstrap_owner : son
-- perimetre est deja garanti exact par un meta-test permanent
-- (tests/deny/meta-auth-bootstrap-owner-perimeter.test.js) - l'elargir
-- romprait cette garantie.
SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grants_admin_owner') AS exists \gset
\if :exists
  \echo 'grants_admin_owner existe deja, ignore.'
\else
  CREATE ROLE grants_admin_owner NOLOGIN BYPASSRLS;
  -- INHERIT FALSE (ADR 0004) : l'appartenance suffit pour ALTER ... OWNER TO, sans donner au schema owner les
  -- droits de table du role.
  GRANT grants_admin_owner TO edutrack_schema_owner WITH INHERIT FALSE;
\endif

GRANT CREATE ON SCHEMA public TO grants_admin_owner;

-- Ajoute en etape 4 du module A (ADR 0004) : proprietaire des fonctions d'administration des ROLES
-- applicatifs (user_roles). SANS BYPASSRLS : ses droits passent par des policies explicites, limitees a
-- user_roles et role_audit_log. N'est PAS edutrack_schema_owner, qui peut supprimer une table : une fonction
-- SECURITY DEFINER lui appartenant s'executerait avec ce pouvoir. Perimetre fige par
-- tests/deny/meta-roles-admin-owner-perimeter.test.js.
SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'roles_admin_owner') AS exists \gset
\if :exists
  \echo 'roles_admin_owner existe deja, ignore.'
\else
  CREATE ROLE roles_admin_owner NOLOGIN;
  -- INHERIT FALSE : l'appartenance suffit pour ALTER ... OWNER TO, mais NE DONNE PAS au schema owner les
  -- droits ni les policies du role (sinon il ecrirait dans user_roles directement, hors fonctions).
  GRANT roles_admin_owner TO edutrack_schema_owner WITH INHERIT FALSE;
\endif

GRANT CREATE ON SCHEMA public TO roles_admin_owner;

-- Ajoute en Phase 7, meme cause mecanique que auth_bootstrap_owner/
-- grants_admin_owner : edutrack_schema_owner n'a pas BYPASSRLS, et
-- FORCE ROW LEVEL SECURITY sur classes/periods/grades/student_averages
-- (unit_isolation_select) bloquerait un rechargement complet multi-unites
-- en un seul run sans poser le contexte unite par unite. etl_loader_role
-- lui-meme n'a et n'aura jamais de GRANT table direct (meme principe que
-- A1 pour app_role) - il appelle uniquement les fonctions de chargement
-- dediees (migration 20261126000015), possedees par ce role BYPASSRLS.
-- Voir docs/architecture/adr-0003-structure-de-chargement-etl.md.
SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'etl_loader_owner') AS exists \gset
\if :exists
  \echo 'etl_loader_owner existe deja, ignore.'
\else
  CREATE ROLE etl_loader_owner NOLOGIN BYPASSRLS;
  GRANT etl_loader_owner TO edutrack_schema_owner WITH INHERIT FALSE;
\endif

GRANT CREATE ON SCHEMA public TO etl_loader_owner;

-- Ajoute en etape 5 du module A (directeur de projet, 04/12/2026) : proprietaire UNIQUE de toutes les fonctions
-- d'ecriture applicatives (SECURITY DEFINER accordees a app_role), tous modules confondus. N'est PAS
-- edutrack_schema_owner, qui peut supprimer une table : une fonction SECURITY DEFINER lui appartenant s'executerait
-- avec ce pouvoir (meme argument que roles_admin_owner). SANS BYPASSRLS : ses droits passent par des policies
-- explicites, table par table. Invariant meta-teste : aucune fonction SECURITY DEFINER accordee a app_role
-- n'appartient a edutrack_schema_owner (tests/deny/meta-definer-function-owner.test.js) ; perimetre fige par
-- tests/deny/meta-app-functions-owner-perimeter.test.js.
SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_functions_owner') AS exists \gset
\if :exists
  \echo 'app_functions_owner existe deja, ignore.'
\else
  CREATE ROLE app_functions_owner NOLOGIN;
  -- INHERIT FALSE : l'appartenance suffit pour ALTER ... OWNER TO, sans donner au schema owner les droits du role.
  GRANT app_functions_owner TO edutrack_schema_owner WITH INHERIT FALSE;
\endif

GRANT CREATE ON SCHEMA public TO app_functions_owner;
