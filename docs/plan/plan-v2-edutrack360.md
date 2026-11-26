# Plan v2 (approuve) - EduTrack360 : socle + module Notes (lecture seule)

Ce fichier est la version durable du plan approuve par le directeur de
projet, incluant les cinq precisions integrees avant le demarrage de la
Phase 0. Reference faisant foi pour les phases suivantes ; le detail complet
(tableaux de risques, dependances verifiees, sources) est dans l'historique
de conversation de planification et repris ici dans ses points structurants.

## Decisions actees

- **A1** - Aucun GRANT table pour `app_role`. Couche d'acces ecrite a la main.
  CORRIGE EN PHASE 2, par preuve empirique (`docs/phase2/notes-phase2.md`) :
  pas de vues `security_invoker` (ca exigerait un GRANT direct a app_role sur
  la table de base, ce qui viole A1) - vues DEFINER-style (par defaut),
  app_role n'a GRANT que sur les vues. RLS forcee = seconde barriere.
- **A2** - Authentification OIDC contre Google Workspace, pas d'IdP
  auto-heberge. Verification serveur : emetteur, audience, expiration,
  signature, **puis revendication `hd`** comparee au domaine attendu (jamais
  le suffixe de l'adresse - voir `docs/architecture/authentification-google.md`).
  Aucun jeton stocke. Session via `iron-session` (cookie httpOnly, sameSite
  strict, secure). Invariant : domaine valide != perimetre. Zero grant dans
  `user_unit_grants` = zero donnee visible, quel que soit le compte Google.
- **A4** - `user_unit_grants` saisi et administre a la main par le directeur
  de projet (aucun groupe Workspace par ecole/fonction n'existe).
- **A5** - Minimisation stricte (voir tableau des colonnes dans les echanges
  de planification). Pseudonymisation : `student_code` aleatoire, **non
  calculable** depuis l'identifiant national (pas de hash). Table de
  correspondance hors base applicative, jamais accessible a `app_role`,
  stockee sur le reseau ETL uniquement (voir `docs/architecture/topologie-reseau.md`).
  **Construit et verifie localement en Phase 7** (conteneur Postgres
  separe, `infra/pseudonym-store/`, `docs/phase7/notes-phase7.md`).
  Colonnes calculees (`rank`, `cohort_size`, `support_capacity_signal`)
  **jamais repliquees** depuis la source - calculees en base applicative.
- **A6** - Mention obligatoire sur tout classement : "capacite
  d'accompagnement, pas un diagnostic".
- Seuils de `support_capacity_signal` : non definis, non inventes, table de
  configuration a valider par le metier (voir
  `docs/architecture/signal-accompagnement-et-fraicheur.md`).
- Fraicheur : date du dernier chargement ETL reussi visible sur toute page
  de donnees ETL.
- **A7, A8, A9** - Trois exigences de produit du module notes, actees mais
  **non implementees** (identifiees comme absentes du depot par la
  relecture de Phase 6, `docs/phase6/rapport-relecture-phase6.md` point
  f - omission du directeur de projet au moment de l'approbation initiale
  du plan, pas une omission de la session de developpement). A construire
  en Phase 8 (API + UI), avec leurs propres tests avant d'etre considerees
  terminees :
  - **A7 - Seuil de silence.** Un eleve dont le nombre d'evaluations
    notees de la periode est inferieur au seuil configure n'apparait dans
    aucune liste. L'ecran indique combien d'eleves ont ete ecartes pour
    cette raison, sans les nommer. Le seuil vit dans la table de
    configuration, par cycle, avec sa date de prise d'effet.
  - **A8 - Refus d'etiqueter.** Aucun champ ne porte un nom qui qualifie
    l'eleve. Un controle automatique parcourt le schema et echoue si un
    tel nom apparait. La mention obligatoire (A6) est presente sur toute
    page de classement, verifiee par un test.
  - **A9 - Toute alerte cite ses elements.** Chaque ligne signalee donne
    la regle declenchee, les notes qui l'ont declenchee avec leur
    evaluation et leur matiere, le seuil applique et sa version. Aucune
    alerte ne provient d'une table dont le mode de calcul n'est pas
    documente. Un recalcul a partir des elements cites aboutit au meme
    signalement.

## Roles Postgres (4 actes + 3 ajoutes en Phase 3/4/7, par necessite mecanique)

`edutrack_schema_owner` (possede tout, migrations DDL, jamais utilise par
l'app en execution) / `app_role` (EXECUTE seul, aucun GRANT table, RLS
forcee) / `etl_loader_role` (EXECUTE seul sur fonctions de chargement
dediees) / `etl_source_reader_role` (SELECT seul sur la source, colonnes
limitees A5, cree seulement apres autorisation ecrite).

**5e role, `auth_bootstrap_owner`** (`NOLOGIN`, `BYPASSRLS`, jamais de mot
de passe, n'apparait dans aucune chaine de connexion) : ajoute en Phase 3,
pas prevu au moment de l'approbation du plan. Necessaire parce que
`edutrack_schema_owner` n'a pas `BYPASSRLS` et ne peut donc pas, meme en
tant que proprietaire, creer la toute premiere ligne d'un utilisateur sous
`FORCE ROW LEVEL SECURITY` + `self_only` (l'identite n'existe pas encore
au moment ou elle devrait se filtrer elle-meme). Son seul usage : etre
proprietaire de la fonction `find_or_create_user` (migration 10). Detail
empirique complet : `docs/phase3/notes-phase3.md`. Ecart d'architecture
documente formellement : `docs/architecture/adr-0001-resolution-identite-premier-login.md`.
Perimetre garanti par un meta-test permanent (detection depuis le
catalogue, pas une liste ecrite a la main) :
`tests/deny/meta-auth-bootstrap-owner-perimeter.test.js`.

**6e role, `grants_admin_owner`** (`NOLOGIN`, `BYPASSRLS`) : ajoute en
Phase 4, meme cause mecanique que le 5e - `edutrack_schema_owner` ne peut
ni lire ni ecrire dans `user_unit_grants`/`users` pour un autre
utilisateur que lui-meme, rendant A4 ("administre a la main")
inexecutable tel qu'approuve. Possede exactement
`grant_unit_access`/`revoke_unit_access`/`list_user_unit_grants`
(migrations 11-12, avec journal d'audit append-only `grant_audit_log` -
qui, quoi, quand), `EXECUTE` accorde uniquement a `edutrack_schema_owner`
- jamais a `app_role`. Detail empirique : `docs/phase4/notes-phase4.md`.
Ecart documente : `docs/architecture/adr-0002-administration-des-grants.md` -
confirme sur le fond par le directeur de projet, l'attribution initiale
non verifiee restant consignee separement pour la relecture de Phase 6
(section "Confirmation explicite" du document). Perimetre garanti par
`tests/deny/meta-grants-admin-owner-perimeter.test.js`.

**7e role, `etl_loader_owner`** (`NOLOGIN`, `BYPASSRLS`) : ajoute en
Phase 7, meme cause mecanique que les 5e/6e - `edutrack_schema_owner` ne
peut pas ecrire a travers plusieurs unites en un seul run sans
`BYPASSRLS` (recharge complete, decision du directeur de projet,
2026-11-26). Possede exactement `source_unit_mappings`/`load_quarantine`
et 5 fonctions (`start_school_year_reload`, `load_grade`,
`load_student_average`, `finish_school_year_reload`, `list_quarantine`),
`EXECUTE` accorde uniquement a `etl_loader_role` - qui n'a et n'aura
jamais de GRANT table direct, meme principe que A1 pour `app_role`.
Detail empirique et regression trouvee en le construisant (policy RLS
`FOR ALL` reintroduisant la fuite deja corrigee en Phase 2) :
`docs/architecture/adr-0003-structure-de-chargement-etl.md`,
`docs/phase7/notes-phase7.md`. Perimetre garanti par
`tests/deny/meta-etl-loader-owner-perimeter.test.js`.

## Hebergement

VPS existant, Coolify, 22 Go RAM / 91 Go disque disponibles. Base applicative
en conteneur Postgres dedie, reseau Docker propre (`reseau-portail`), jamais
relie au reseau de la pile Supabase source. ETL en job ponctuel (pas un
service permanent), reseau Docker distinct (`reseau-etl`), seul composant a
toucher les trois mondes (source, base applicative, correspondance) - detail
dans `docs/architecture/topologie-reseau.md`.

## Version PostgreSQL (tranchee en Phase 1, point 2)

Base applicative : **PostgreSQL 17**, independante de la source (Supabase,
PostgreSQL 15 - aucun lien de version entre les deux, l'ETL est en lecture
seule et ne depend d'aucune fonctionnalite specifique a la version de la
source).

Verification de repli sur PostgreSQL 16 (si Coolify l'imposait) : les 6
migrations de la Phase 1 ont ete executees **empiriquement**, sans
modification, contre un conteneur PostgreSQL 16.15 ephemere - memes
migrations, memes 7 tests de refus, 7/7 passes. Aucune fonctionnalite
propre a la 17 n'est utilisee (`gen_random_uuid()` : core depuis PG13 ;
`FORCE ROW LEVEL SECURITY` et `CREATE POLICY` : depuis PG9.5 ; le reste -
`string_to_array`, `current_setting`, tableaux `uuid[]`, fonctions SQL
`STABLE`, `GRANT`/`REVOKE` - est ancien et commun aux deux versions). La base
applicative reste donc deployable en 16 sans changement si necessaire.

## Phases (0 a 10)

0. Garde-fous, autorisations, signalement, topologie reseau - **en cours**.
1. Schema, 4 roles Postgres, RLS forcee, harnais de tests de refus.
2. Couche d'acces aux donnees (A1) + essai TypeScript 7.0.2 (repli 5.x si
   echec, decision non prise d'avance).
3. Authentification Google Workspace OIDC (A2).
4. Identites et perimetres (A4).
5. Sauvegarde, restauration, retour arriere (nouvelle phase v2).
6. Relecture de securite independante n°1 (couvre phases 1 a 5).
7. ETL lecture seule depuis la source (porte Phase 0 obligatoire).
8. API notes (lecture seule) + UI, mention A6, date de fraicheur (point 4).
9. Relecture de securite independante n°2 (authentification Google en
   situation reelle, sessions, CSRF, en-tetes, fuites HTML/journaux) - avant
   toute donnee reelle.
10. Cloture conformite.

## Arbitrages dependances actes

- `node-pg-migrate@9.0.0` : 3 avis modérés transitifs (`glob`/`minimatch`)
  **acceptes sans retrogradation** - outil execute localement, jamais expose
  en production.
- `typescript@7.0.2` : a essayer en Phase 2, repli 5.x si la chaine d'outils
  ne suit pas - mesure, pas tranche d'avance.
- `openid-client@6.9.1`, `jose@6.2.18`, `iron-session@9.1.1` : 0 avis mesure
  au 23/11/2026 (`npm audit`). `iron-session` exige Node >= 22.13.0 - plancher
  retenu pour tout le projet (plus strict que le `>=20.9.0` de Next.js).
