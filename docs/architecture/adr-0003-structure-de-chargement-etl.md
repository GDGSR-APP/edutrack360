# ADR 0003 - Structure de chargement ETL (Phase 7) : etl_loader_owner, quarantaine, rechargement complet

**Statut** : construit et verifie par execution reelle (local, voir
`npx vitest run` ci-dessous). Suit le modele des ADR 0001/0002 - meme
cause mecanique, un troisieme role.

## Contexte

Plan v2, roles Postgres : `etl_loader_role` "EXECUTE seul sur fonctions de
chargement dediees", "jamais de GRANT table direct" (`infra/bootstrap-roles.sql`,
`.env.example`). Aucune fonction de chargement n'existait encore. Les
migrations 7/8 (Phase 2) avaient deja anticipe le besoin d'ecriture en
nommant `etl_loader_role` directement dans des policies RLS
(`owner_and_etl_write*`, `FOR INSERT/UPDATE/DELETE`) - une intention
correcte, mais qui presuppose un GRANT table direct, contrairement a la
decision ecrite ensuite dans `infra/bootstrap-roles.sql`.

En parallele, le directeur de projet a decide (2026-11-26,
`docs/phase7/dossier-role-lecture-production.md`) que le chargement se
ferait par **recharge complete de l'annee scolaire en cours**, pas en
incremental (volume : 3-4 imports/mois).

## Ce qui s'est revele necessaire, par execution

**1. Meme cause mecanique que les ADR 0001/0002.** `edutrack_schema_owner`
n'a pas `BYPASSRLS`. `FORCE ROW LEVEL SECURITY` + `unit_isolation_select`
sur `classes`/`periods`/`grades`/`student_averages` filtrent par
`app.current_unit_ids` - un rechargement complet traverse plusieurs
unites (potentiellement les 13 unites ecole-cycle - correction du
27/11/2026, voir `docs/phase7/dossier-premier-chargement-reel.md`,
section 4.1 ; ce document disait a tort "18 ecoles") dans un seul run, ce
qui exigerait
de poser et reposer ce contexte unite par unite si l'ecriture passait par
un role sans `BYPASSRLS`. Meme remede que pour `find_or_create_user`
(ADR 0001) et l'administration des grants (ADR 0002) : un role
`BYPASSRLS` dedie et etroit.

**2. `etl_loader_role` ne doit JAMAIS avoir de GRANT table direct.**
Corrige en consequence : les policies `owner_and_etl_write*` de
migrations 7/8, qui nommaient `etl_loader_role`, sont retirees
(migration `20261126000013_etl_loader_write_policy_correction.cjs`) -
l'ecriture passe exclusivement par des fonctions `SECURITY DEFINER`
possedees par le nouveau role.

**3. Regression reelle trouvee et corrigee en construisant cette
migration.** Une premiere version de la migration 13 consolidait les
trois policies par commande (`INSERT`/`UPDATE`/`DELETE`) en une seule
policy `FOR ALL`. Execution reelle : 15 des 91 tests existants echouaient
immediatement (`v_classes`/`v_grades`/etc. renvoyant toutes les unites a
un role qui n'en avait aucune). Cause : exactement la fuite deja corrigee
par la migration 8 en Phase 2 - une vue DEFINER-style s'execute comme son
proprietaire, et une policy `FOR ALL USING (true)` s'applique alors AUSSI
en `SELECT`, neutralisant `unit_isolation_select` (policies permissives
combinees par `OR`). Corrige en revenant a trois policies scopees par
commande, jamais une seule `FOR ALL` - lecon de la migration 8
redecouverte par execution, pas relue avant d'ecrire la migration 13.

**4. La recharge complete n'avait aucun chemin d'execution sans deux
ajouts de schema.** `grades`/`student_averages` n'avaient ni colonne de
portee annee scolaire, ni moyen de detecter une ligne devenue obsolete
(disparue de la source entre deux runs). Ajoute (migration
`20261126000014_school_year_scope_and_reload_tracking.cjs`) :
`school_year` (portee), `loaded_in_run_id` (quelle execution a
confirme cette ligne en dernier), et une contrainte d'unicite sur la cle
naturelle (`student_code`, `class_id`, `subject_id`, `period_id`,
`school_year`) permettant un `UPSERT` idempotent.

## Decision

Nouveau role **`etl_loader_owner`** (`NOLOGIN`, `BYPASSRLS`, aucun mot de
passe, `infra/bootstrap-roles.sql`) - **distinct** de `auth_bootstrap_owner`/
`grants_admin_owner` (perimetres deja garantis exacts par leurs propres
meta-tests permanents).

Cinq fonctions (migration `20261126000015_etl_loader_owner_and_load_functions.cjs`),
possedees par `etl_loader_owner`, `EXECUTE` accorde **uniquement a
`etl_loader_role`** :

- `start_school_year_reload(p_school_year)` - ouvre un run
  (`etl_load_runs`).
- `load_grade(...)` / `load_student_average(...)` - resolvent l'unite
  depuis `source_unit_mappings` (code source -> `units.id`) ; si
  introuvable, **quarantaine** la ligne (`load_quarantine`) au lieu
  d'echouer ou de la perdre silencieusement ; resolvent niveau/matiere/
  periode par code (referentiels petits et controles - absence =
  `RAISE EXCEPTION`, pas une quarantaine, c'est une erreur de
  configuration a corriger bruyamment) ; trouvent-ou-creent la classe ;
  `UPSERT` sur la cle naturelle, marquent `loaded_in_run_id`.
- `finish_school_year_reload(p_run_id)` - supprime toute ligne de
  l'annee scolaire du run dont `loaded_in_run_id` ne correspond pas au
  run courant (absente de la source a ce passage), cloture le run.
- `list_quarantine(p_run_id)` - visibilite minimale pour l'operateur/ETL,
  meme necessite que `list_user_unit_grants` (ADR 0002) : meme le
  proprietaire ne peut pas lire une table qu'il possede sans une fonction
  dediee s'il veut que l'appelant (`etl_loader_role`) y ait acces sans
  GRANT table.

**Quarantaine - invariant A5 preserve par construction.**
`load_quarantine` ne porte AUCUNE colonne reprenant le contenu brut
d'une ligne source (pas de `jsonb`), seulement des colonnes typees
(`reason`, `source_unit_code`, `student_code`, `subject_code`,
`period_code`) - et `student_code` y figure seul, jamais `code_massar`
: au moment ou ces fonctions sont appelees, la pseudonymisation a deja
eu lieu (store separe, hors de ce depot). Verifie par
`tests/deny/sentinel-code-massar-sweep.test.js`.

Perimetre exact, garanti par un meta-test permanent
(`tests/deny/meta-etl-loader-owner-perimeter.test.js`, detection depuis
le catalogue systeme) :

- Possede exactement 2 tables (`source_unit_mappings`, `load_quarantine`,
  toutes deux RLS forcee + zero policy) et 5 fonctions.
- Recoit un GRANT explicite (pas une propriete) sur `units`/`levels`/
  `subjects`/`periods` (lecture), `classes` (lecture + creation),
  `grades`/`student_averages` (lecture/ecriture/suppression),
  `etl_load_runs` (lecture/ecriture) - rien d'autre.
- Les 5 fonctions ne sont `EXECUTE`-ables que par `etl_loader_owner`
  (implicitement) et `etl_loader_role` - jamais `app_role`, jamais
  `PUBLIC` (`tests/deny/etl-loader-role-zero-grant.test.js`).
- Aucun attribut de role dangereux au-dela de `BYPASSRLS` lui-meme.

## Pourquoi l'isolation du store de pseudonymisation est PHYSIQUE, pas logique

Decision du directeur de projet (2026-11-26) : cette raison doit etre
consignee ici, pas seulement vecue pendant la session qui l'a construite.

**L'alternative ecartee** : un schema separe (`pseudonym`, par exemple)
DANS le meme cluster Postgres que la base applicative, avec zero `GRANT
USAGE` sur ce schema pour `app_role`/`etl_loader_role`. Plus simple a
deployer (un seul conteneur), et le plan v2 ne demandait rien de plus
precis qu'"hors base applicative, jamais accessible a `app_role`".

**Pourquoi ce n'est pas ce qui a ete construit.** Un schema separe dans
le MEME cluster partage trois choses avec la base applicative qu'une
isolation physique n'a pas a partager :

1. **Le meme espace de roles.** `app_role` existerait, nommement, dans ce
   cluster - l'isolation reposerait entierement sur l'ABSENCE d'un
   `GRANT USAGE ON SCHEMA pseudonym TO app_role`. Une seule migration
   erronee, un seul `GRANT ALL ... TO PUBLIC` saisi par erreur (deja
   observe sur la base SOURCE - `docs/phase0/signalement-etat-source.md`,
   609 droits accordes a `anon`/`authenticated`), et l'isolation
   disparait sans qu'aucun attribut de role n'ait change.
2. **Le meme point de connexion reseau.** Si le pooler de connexions de
   l'application, ou une faille applicative (injection SQL, ou plus
   simplement une fuite de la chaine de connexion `APP_ROLE_DATABASE_URL`),
   donnait acces au cluster, le schema serait a portee - seul un GRANT
   (point 1) s'y opposerait encore.
3. **Le meme rayon d'explosion en cas de restauration/sauvegarde
   malencontreuse** : une restauration de la base applicative (Phase 5,
   `docs/phase5/notes-phase5.md`) restaurerait aussi ce schema s'il vivait
   dans le meme cluster/dump.

**Ce que l'isolation physique garantit a la place, par construction, pas
par configuration** : dans `infra/pseudonym-store/` (conteneur separe,
reseau Docker separe en production - `docs/architecture/
topologie-reseau.md`, `reseau-store` uniquement depuis la revision du
01/12/2026, voir section suivante), **`app_role` et
`etl_loader_role` n'existent pas**. Il n'y a pas de GRANT a auditer, pas
de regression possible par une migration erronee future : le role
n'apparaitrait dans `pg_roles` de ce conteneur que si quelqu'un l'y
creait explicitement, un acte visible et volontaire, pas un oubli de
REVOKE. `tests/deny/pseudonym-store.test.js` le prouve en tentant une
connexion avec les identifiants `app_role`/`etl_loader_role` contre CE
conteneur - la preuve est "le role n'existe pas", jamais "le role existe
mais n'a pas le GRANT".

**Correspondance avec la decision deja actee au plan v2 (A5)** : ce
n'etait pas une amelioration inventee par cette session - le plan et
`docs/architecture/topologie-reseau.md` demandaient deja "hors base
applicative... stockee sur le reseau ETL uniquement", ce qui EST une
isolation physique, pas un schema. Construire un schema separe aurait
ete une approximation locale plus faible que ce qui etait deja decide,
pas une execution fidele de la decision.

## Revision du 01/12/2026 : le store sur son propre reseau, sans sortie

**Changement de conception, decide par le directeur de projet.** Il est
consigne ici parce qu'il conditionne le sens de la section precedente.

**Ce qui etait prevu** : le store attache a `reseau-etl`, le reseau propre
de l'ETL.

**Le defaut** : `reseau-etl` ne peut pas etre un reseau Docker interne,
puisque l'ETL doit lire la Supabase source. Tout conteneur d'un reseau
bridge non interne dispose de la sortie NAT de ce reseau. Le store
heritait donc d'une sortie vers la source et vers internet. L'isolation
physique decrite plus haut ferme l'**entree** (aucun role applicatif dans
ce conteneur), mais un store capable de **sortir** peut exfiltrer la table
de correspondance, la seule donnee qui defait la pseudonymisation. Cette
sortie videait de son sens la separation physique. Le defaut a ete trouve
en preparant la batterie de tests reseau, dont le test 5 (store -> source
et internet) aurait ete non conforme.

**Decision** : un quatrieme reseau, `reseau-store` (`edutrack_store_net`
sur GDServer), cree avec `--internal`. Le store n'est attache qu'a lui :
il n'a **aucune sortie**. L'ETL le rejoint pendant un run seulement, comme
il rejoint `reseau-base-applicative`. L'ETL reste le seul pont, ce qui est
sa fonction.

**Ce qui ne change pas** : le chemin entrant ETL -> store est identique.
L'ETL rejoint le store dans les deux versions. La garantie "le role
n'existe pas" de la section precedente est inchangee.

**Preuve attendue** : tests 5 et 6 de la batterie
(`infra/reseaux-docker/etape-1-reseaux-et-tests.md`). Le test 5 verifie
l'absence de sortie hors run et pendant un run. Le test 6 verifie que l'ETL
est detache du store hors run. Non encore executes.

## Consequences

- Le nombre de roles Postgres de ce projet est desormais 4 actes + 3
  ajoutes (Phase 3 : `auth_bootstrap_owner` ; Phase 4 :
  `grants_admin_owner` ; Phase 7 : `etl_loader_owner`), tous pour la
  meme raison mecanique (`FORCE ROW LEVEL SECURITY` sans `BYPASSRLS` sur
  le role qui devrait pouvoir ecrire a travers plusieurs perimetres en un
  seul appel), jamais pour une derive de perimetre volontaire.
- "Rechargement complet, pas incremental" a maintenant un sens
  operationnel precis : `start_school_year_reload` -> N appels a
  `load_grade`/`load_student_average` (un par ligne source lue, deja
  pseudonymisee) -> `finish_school_year_reload`, qui retire ce qui n'a
  pas ete reconfirme ce run.
- Pattern reutilisable confirme une troisieme fois (ADR 0001, 0002, 0003) :
  toute ecriture multi-perimetre bloquee par `self_only`/`unit_isolation`
  + `FORCE RLS` se resout par un role `BYPASSRLS` dedie et etroit, jamais
  par un role existant elargi, jamais par `FOR ALL` quand des vues
  DEFINER-style existent sur les memes tables.
- Store de correspondance pseudonymisation : CONTENEUR SEPARE
  (`infra/pseudonym-store/`, `infra/docker-compose.test.yml`), pas une
  deuxieme base dans le cluster applicatif - l'isolation est physique
  (aucun role applicatif n'existe dans ce conteneur), pas un GRANT a
  auditer. Depuis le 01/12/2026, il est sur un reseau interne propre, sans
  sortie (section "Revision du 01/12/2026"). Verifie en tentant de se connecter a ce conteneur avec les
  identifiants `app_role`/`etl_loader_role` (`tests/deny/pseudonym-store.test.js`).

`npx vitest run` : 91 tests existants + les nouveaux de cette ADR,
tous verts apres correction de la regression du point 3. `npx tsc` et
`npx eslint src` non affectes (aucun fichier `src/` touche par cette
ADR).
