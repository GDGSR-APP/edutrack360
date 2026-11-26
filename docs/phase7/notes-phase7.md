# Notes Phase 7 (volet applicatif) - trouvailles empiriques

Phase 7 a deux volets distincts, construits en parallele, independants
l'un de l'autre : la lecture depuis la source (`infra/prod-etl-reader/`,
`docs/phase7/dossier-role-lecture-production.md` - execute par le
directeur de projet lui-meme, un jour a la fois) et le volet decrit ici,
cote base APPLICATIVE - la table de correspondance de pseudonymisation,
la mise en quarantaine des lignes sans unite mappable, et la structure
de chargement. Le second ne depend pas de l'avancement du premier.

## 0. Ecart de sequence TDD, consigne comme en Phase 1

La demande explicite etait "tests de refus d'abord". Ce qui s'est
reellement passe : les migrations ont ete ecrites, puis les tests de
perimetre/deny ont ete ecrits et executes contre l'implementation deja
en place, pas avant elle - meme ecart que documente honnetement en
Phase 1 (`docs/phase1/notes-phase1.md`), pas corrige retroactivement
dans l'historique. Ce que la sequence reelle a quand meme produit, par
execution et pas par affirmation :

- Une regression reelle trouvee en meme temps que l'implementation
  (migration 13, `FOR ALL` au lieu de policies scopees par commande -
  detail complet dans `docs/architecture/adr-0003-structure-de-chargement-etl.md`,
  point 3) - 15/91 tests EXISTANTS ont echoue immediatement, pas un test
  neuf : la suite deja en place a servi de garde-fou, meme sans tests
  neufs ecrits avant le code qui les a declenches.
- Une fois les tests neufs ecrits, une mutation reelle par test critique
  (grant table direct ajoute a `etl_loader_role`, puis a la liste
  d'exclusion ; sentinelle `code_massar` injectee directement dans une
  colonne texte) pour confirmer qu'ils peuvent reellement echouer, pas
  seulement passer par construction - voir le detail par fichier
  ci-dessous.

## 1. Store de correspondance pseudonymisation - isolation physique, pas RLS

`infra/pseudonym-store/bootstrap.sql` + `infra/docker-compose.test.yml`
(service `postgres-pseudonym-test`, port 55433, CONTENEUR SEPARE du
cluster applicatif). Une seule table (`student_code_mapping`), une seule
fonction (`get_or_create_student_code`, idempotente sous concurrence via
`INSERT ... ON CONFLICT DO NOTHING` puis `SELECT`). Pas de RLS : un seul
role consomme ce store, l'isolation vient de la separation physique
elle-meme - prouve en tentant de se connecter a ce conteneur avec les
identifiants `app_role`/`etl_loader_role` (le role n'y existe simplement
pas), pas en inspectant un GRANT absent.

## 2. Structure de chargement et quarantaine

Detail architectural complet dans
`docs/architecture/adr-0003-structure-de-chargement-etl.md`. Resume :
`etl_loader_owner` (BYPASSRLS, meme necessite mecanique que
`auth_bootstrap_owner`/`grants_admin_owner`), 5 fonctions, 2 tables
(`source_unit_mappings`, `load_quarantine`). Une ligne sans unite
mappable part en quarantaine (colonnes typees uniquement, jamais
`code_massar`) au lieu d'echouer ou d'etre perdue. Niveau/matiere/
periode inconnus levent une exception bruyante - ce sont des
referentiels petits et controles, une absence est une erreur de
configuration, pas une donnee a mettre en quarantaine ligne par ligne.
Rechargement complet idempotent (`UPSERT` sur la cle naturelle
`student_code`/`class_id`/`subject_id`/`period_id`/`school_year`, retrait
des lignes non reconfirmees a la fin du run).

## 3. Balayage de sentinelle - ferme un controle en attente jamais reellement inscrit

`003-grants.sql` (dossier de lecture source) annoncait depuis sa
redaction initiale que l'invariant "`code_massar` ne doit jamais
atteindre la base applicative" serait "inscrit dans
`docs/phase0/controles-en-attente.md` tant que ce test n'existe pas".
Verifie par relecture directe de ce fichier en construisant
`tests/deny/sentinel-code-massar-sweep.test.js` : **cette inscription
n'avait en realite jamais ete faite** - un gap de suivi documentaire,
pas une fausse promesse corrigee a temps. Sans objet desormais : le test
existe, fait transiter une sentinelle par le seul chemin reel (store de
pseudonymisation -> `load_grade`) et balaie toutes les colonnes texte de
la base applicative, decouvertes depuis le catalogue - zero occurrence.
Mutation testee manuellement (sentinelle inseree directement dans
`grades.source_row_version`, confirmee detectee par la meme requete de
balayage) avant d'etre retiree.

## 4. Correction retroactive des migrations 7/8 (Phase 2)

`etl_loader_role` y etait deja nomme dans des policies RLS d'ecriture,
anticipant un GRANT table direct jamais accorde depuis - contredit par
`infra/bootstrap-roles.sql`/`.env.example`, ecrits plus tard. Retire
(migration 13), au profit des fonctions `SECURITY DEFINER` de la
migration 15. Detail et regression trouvee en le faisant : ADR 0003.

## Resultat

`npx vitest run` : 91 tests prealables + les nouveaux de cette phase,
tous verts. `npx tsc`/`npx eslint src` non affectes (aucun fichier
`src/` touche).
