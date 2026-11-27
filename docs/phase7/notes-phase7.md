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

## 5. Le job ETL lui-meme (`src/etl/`) - jamais connecte a la production

Construit en local, en parallele du jour 2 (qui n'a pas encore eu lieu
au moment de ce travail). Quatre exigences du directeur de projet
(2026-11-26), chacune verifiee par execution reelle, pas affirmee :

- **Frontiere de pseudonymisation** (`src/etl/pseudonymize.ts`) : seul
  point du job qui voit `code_massar`. Toute erreur y est avalee et
  remplacee par un message generique - jamais relancee telle quelle (une
  erreur Postgres de type/contrainte citerait la valeur en cause).
  `tests/deny/etl-job-pseudonymization-boundary.test.js` fait transiter
  une sentinelle par le job REEL (pas un appel manuel aux fonctions SQL)
  et balaie donnees ET journaux - succes et echec.
- **Atomicite** (`src/etl/run.ts`) : tout un run tient dans UNE transaction
  Postgres (`BEGIN` avant la premiere ligne, `COMMIT` apres
  `finish_school_year_reload`) - MVCC garantit qu'aucun lecteur ne voit
  jamais un etat intermediaire. Prouve par DEUX interruptions reelles
  (`tests/deny/etl-job-atomicity.test.js`) : une erreur rattrapee
  (niveau inconnu sur la 2e ligne d'un run, la 1ere ligne deja ecrite
  dans la transaction reste annulee elle aussi) et une connexion tuee
  brutalement (`pg_terminate_backend`, sans aucun code de rattrapage -
  Postgres annule seul).
- **Fraicheur** (`v_latest_successful_etl_run`) : seul
  `finish_school_year_reload` pose `status='success'`. Un run echoue
  pose `status='failed'` (nouvelle fonction `fail_school_year_reload`,
  migration 16) ; un run dont la connexion meurt avant meme cela reste a
  `'running'` pour toujours - les deux sans danger, aucun des deux n'est
  `'success'`. `tests/deny/etl-job-freshness.test.js` montre explicitement
  qu'un `MAX(finished_at)` naif SANS le filtre `status` serait trompeur
  (le run echoue a un `finished_at` plus recent que le run reussi) - et
  que la vue, elle, ne l'est pas.
- **Aucun secret, aucun defaut silencieux** (`src/etl/config.ts`) : les 3
  connexions viennent de 3 variables d'environnement nommees, le job leve
  immediatement si une seule manque - verifie par
  `tests/deny/etl-job-env-validation.test.js`.

**Trouvaille reelle, en ecrivant `src/etl/source.ts`** : `003-grants.sql`
n'accordait AUCUNE colonne de portee (annee scolaire) ni de rattachement
(unite/niveau/classe) sur `notes_matieres`,
`moyennes_semestrielles_officielles`, ni `etablissement` sur
`dim_classes` - le job n'aurait jamais pu savoir a quelle annee, unite,
niveau ou classe une ligne appartenait. Corrige avant jour 2 (point 9 de
`003-grants.sql`), pas rattrape apres coup - voir
`docs/phase7/dossier-role-lecture-production.md`.
`tests/deny/etl-job-source-read.test.js` lit reellement ces colonnes
contre le gabarit de source PERSISTANT (`infra/etl-job-test/`, distinct
du conteneur jetable de `infra/prod-etl-reader/local-verify/run.sh`).

## 6. `average_kind` - le point ouvert signale est resolu, pas invente

Decision du directeur de projet (2026-11-27) : `moyennes_semestrielles_officielles`
porte la moyenne GENERALE du semestre, toutes matieres confondues - une
moyenne d'eleve, pas une moyenne par matiere. Le conflit venait de la
conception de `student_averages` (`subject_id NOT NULL`, decidee en
Phase 1), pas de la source - rien n'a ete invente de ce cote.

Migration `20261127000017_student_average_kind.cjs` : `subject_id`
devient nullable ; une colonne EXPLICITE `average_kind` (`'subject'` |
`'general'`) porte la nature de la ligne - jamais le `NULL` seul, qui ne
doit pas porter une information metier implicitement. Trois exigences,
toutes verifiees par execution :

1. **Contrainte verifiee EN BASE** (`CHECK`), pas dans le code : les 5
   combinaisons (matiere sans `subject_id`, generale avec `subject_id`,
   `average_kind` invalide, matiere valide, generale valide) testees
   directement contre la contrainte Postgres, pas contre une validation
   applicative.
2. **Annulation ecrite et verifiee AVANT la migration** : `up` applique,
   `down` d'abord echoue (`CREATE OR REPLACE VIEW` ne peut pas retirer
   une colonne - trouvaille reelle, erreur Postgres 42P16), corrige,
   rejoue avec succes (schema exactement revenu a l'etat d'avant), puis
   `up` reapplique. Jamais verifie apres coup.
3. **Isolation par unite pour les deux natures** :
   `tests/deny/student-average-kind-isolation.test.js` - un utilisateur
   sans grant ne voit aucune des deux ; un utilisateur avec grant sur une
   seule unite voit les deux natures de CETTE unite, aucune de l'autre.

**Cle naturelle** (migration 14) passee a `UNIQUE NULLS NOT DISTINCT`
(PostgreSQL 15+) : sans ce changement, deux lignes `'general'` pour le
meme (eleve, classe, periode, annee) n'auraient jamais ete en conflit
(`NULL <> NULL` par defaut dans une contrainte `UNIQUE`), cassant
l'idempotence du rechargement specifiquement pour les moyennes
generales.

**Vue liste-a-surveiller - verifie, pas de double comptage trouve** :
aucune vue existante (migration 9, `v_classes`/`v_grades`/
`v_student_averages`/`v_support_signal_config`/
`v_latest_successful_etl_run`/etc.) n'agrege `student_averages` par
`GROUP BY`/`AVG` - `v_student_averages` est un passthrough simple,
colonne par colonne. Rien a corriger aujourd'hui. Risque reel pour
DEMAIN (Phase 8, pas encore ecrite) : tout futur consommateur qui
agregerait `student_averages` sans filtrer par `average_kind`
compterait la moyenne de matiere ET la moyenne generale ensemble, a
tort. Pre-empte en exposant `average_kind` dans `v_student_averages`
des cette migration, pas en attendant que Phase 8 le decouvre.

`loadStudentAverage` (`src/etl/loader.ts`) est a jour avec cette
decision (parametre `averageKind` ajoute). Toujours pas appele depuis
`runSchoolYearReload` - faute d'une demande explicite de le brancher,
pas faute d'un blocage (celui-ci est resolu).

## Resultat

`npx vitest run` : 142 tests, tous verts (91 prealables a cette session +
51 de Phase 7, store de pseudonymisation/quarantaine/structure de
chargement/job ETL/average_kind compris). `npx tsc`/`npx eslint src
tests` silencieux.
