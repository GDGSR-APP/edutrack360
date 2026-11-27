# Notes Phase 7 - pour la relecture independante

Phase 7 a deux volets, construits en parallele, independants l'un de
l'autre : la **lecture depuis la source** (execution production,
`infra/prod-etl-reader/`, `docs/phase7/dossier-role-lecture-production.md`
- un jour a la fois, par le directeur de projet lui-meme) et le
**volet applicatif** decrit en detail ici (store de pseudonymisation,
quarantaine, structure de chargement, job ETL d'orchestration,
`average_kind`). Ce document couvre le second volet, et resume le
premier uniquement pour le contexte.

## 1. Ce qui est construit

### 1.1 Volet source (resume - detail dans le dossier dedie)

- `etl_source_reader_role` : lecture colonne par colonne, perimetre A5,
  14 tables confirmees. **Jour 1 (26/11/2026) et jour 2 (27/11/2026)
  executes en production, conformes.** Jour 2 avait d'abord trouve un
  echec apparent au controle d'apres (44 fonctions `SECURITY DEFINER`
  rapportees) - du a une confusion heritage-PUBLIC/octroi-nomme dans le
  test, corrigee le jour meme et **verifiee par rejeu reel sur
  production** : seules 10 fonctions sont effectivement accessibles,
  toutes par heritage PUBLIC, aucune ne renvoyant de donnees d'eleves ou
  d'enseignants (detail complet dans
  `docs/phase0/signalement-etat-source.md`, section du 27/11/2026).
  Cette session ne s'est jamais connectee a la production et ne s'y
  connectera jamais - jour 1 et jour 2 ont ete executes par le directeur
  de projet lui-meme.
- `003-grants.sql` corrige trois fois en construisant le volet
  applicatif (point 9) : `annee_scolaire`/`etablissement`/`niveau`/
  `classe` sur `notes_matieres` et `moyennes_semestrielles_officielles`,
  `etablissement`/`annee_scolaire` sur `dim_classes`, puis `semestre` sur
  `moyennes_semestrielles_officielles` - trois gaps reels, trouves en
  ecrivant la lecture reelle du job (`src/etl/source.ts`), corriges avant
  jour 2, jamais rattrapes apres coup.
- Liste d'exclusion explicite (`statut_ebs`, `dossier_ebs`, `cohorte`,
  `nouveau_arrivant`) - probable donnee de sante/handicap (loi 09-08),
  jamais accordee sans decision ecrite distincte et avis legal.
- Deux acces de lecture etendue preexistants sur la source
  (`powerbi_readonly`, `supabase_read_only_user`) trouves lors des
  pre-controles du jour 1 - **non touches par ce dossier, mais une
  condition a part entiere avant toute donnee reelle** (voir section 3).

### 1.2 Volet applicatif

**Store de correspondance de pseudonymisation** (`infra/pseudonym-store/`) -
CONTENEUR POSTGRES SEPARE (port 55433 en local), pas un schema dans le
cluster applicatif. Une table (`student_code_mapping` :
`code_massar` <-> `student_code`), une fonction
(`get_or_create_student_code`, idempotente sous concurrence). Isolation
PHYSIQUE, pas RLS : `app_role`/`etl_loader_role` n'existent simplement
pas dans ce conteneur - raison documentee en detail dans
`docs/architecture/adr-0003-structure-de-chargement-etl.md` (pourquoi
physique plutot que logique).

**Structure de chargement** (migrations 13 a 17) :

- `etl_loader_owner` (`NOLOGIN`, `BYPASSRLS`) - meme necessite mecanique
  que `auth_bootstrap_owner`/`grants_admin_owner` : un rechargement
  complet ecrit a travers plusieurs unites en un seul run, ce qu'
  `edutrack_schema_owner` (sans `BYPASSRLS`) ne peut pas faire sous
  `FORCE ROW LEVEL SECURITY`.
- 6 fonctions `SECURITY DEFINER`, `EXECUTE` uniquement a
  `etl_loader_role` (qui n'a et n'aura jamais de `GRANT` table direct,
  meme principe que A1 pour `app_role`) : `start_school_year_reload`,
  `load_grade`, `load_student_average`, `finish_school_year_reload`,
  `fail_school_year_reload`, `list_quarantine`.
- `source_unit_mappings` (code source -> `units.id`) et `load_quarantine`
  (colonnes typees uniquement - jamais `code_massar`) - 2 tables,
  `FORCE ROW LEVEL SECURITY`, zero policy.
- Une ligne sans unite mappable part en quarantaine au lieu d'echouer ou
  d'etre perdue. Niveau/matiere/periode inconnus levent une exception
  bruyante (referentiels petits et controles - une absence est une
  erreur de configuration, pas une donnee a mettre en quarantaine).
- Rechargement complet idempotent : `UPSERT` sur la cle naturelle
  (`student_code`, `class_id`, `subject_id`, `period_id`,
  `school_year`), retrait des lignes non reconfirmees a la fin du run.

**Le job ETL d'orchestration** (`src/etl/`) - jamais connecte a la
production :

- `config.ts` - charge les 3 connexions depuis l'environnement, aucun
  secret dans le code, aucune valeur par defaut.
- `clients.ts` - seul fichier du job autorise a importer `pg`
  directement (meme discipline que `src/data-access/db.ts` pour
  `app_role`, adaptee : ce job se connecte a 3 bases distinctes avec 3
  roles dedies, aucun chemin via la couche d'acces applicative n'a de
  sens ici).
- `source.ts` - lecture colonne par colonne depuis la source,
  exactement le perimetre de `003-grants.sql`.
- `pseudonymize.ts` - LA frontiere : seul point du job qui voit a la
  fois `code_massar` et `student_code`. Toute erreur y est remplacee par
  un message generique, jamais relancee telle quelle.
- `loader.ts` - enveloppes minces autour des 6 fonctions SQL ; ne
  manipule que `student_code` (jamais `code_massar`).
- `run.ts` - `runSchoolYearReload` : orchestre un rechargement complet
  (notes ET moyennes, les deux natures) dans **une seule transaction
  Postgres**, du premier `BEGIN` au `COMMIT` final.
- `cli.ts` - point d'entree, jamais execute contre la production par
  cette session.

**`average_kind`** (migration `20261127000017`, decision du directeur de
projet, 2026-11-27) : `moyennes_semestrielles_officielles` porte la
moyenne GENERALE du semestre, toutes matieres confondues - pas une
moyenne par matiere. Le conflit venait de la conception de
`student_averages` (`subject_id NOT NULL`, Phase 1), pas de la source.
`subject_id` est devenu nullable ; une colonne EXPLICITE `average_kind`
(`'subject'` | `'general'`) porte la nature de la ligne - jamais le
`NULL` seul, qui ne doit pas porter une information metier
implicitement. `loadStudentAverage` est branche dans
`runSchoolYearReload` : les deux natures passent par le MEME
chargement, la MEME transaction, la MEME idempotence que les notes.

## 2. Ce qui est verifie par execution (pas affirme)

- **Isolation physique du store de pseudonymisation** : tentative de
  connexion au conteneur du store avec les identifiants
  `app_role`/`etl_loader_role` - refusee (le role n'y existe pas).
  `tests/deny/pseudonym-store.test.js`.
- **Perimetre de `etl_loader_owner`** et **zero-grant de
  `etl_loader_role`** : detection depuis le catalogue systeme, preuve par
  mutation (role fautif ajoute, echec constate, annule).
  `tests/deny/meta-etl-loader-owner-perimeter.test.js`,
  `tests/deny/etl-loader-role-zero-grant.test.js`.
- **Recensement de TOUS les roles `BYPASSRLS`** de la base applicative
  (demande explicite, apres le 3e role ajoute) : liste explicite et
  justifiee, echoue si un role non declare porte `BYPASSRLS` ou si un
  autre role devient membre d'un des trois - preuve par mutation (role
  fautif ajoute dans les deux sens, echec constate, annule).
  `tests/deny/meta-bypassrls-roles.test.js`.
- **Quarantaine** : unite non mappable -> ligne en quarantaine, jamais
  dans `grades` ; niveau/matiere/periode inconnus -> exception, pas une
  quarantaine. `tests/deny/load-quarantine.test.js`.
- **Regression reelle trouvee et corrigee en construisant la migration
  13** : une premiere version consolidait 3 policies RLS en une seule
  `FOR ALL`, reintroduisant la fuite deja corrigee en Phase 2 (migration
  8) - 15 des 91 tests EXISTANTS ont echoue immediatement. Corrige en
  revenant a des policies scopees par commande.
- **Defaut reel trouve dans la suite de tests elle-meme** : en ajoutant
  les fichiers de cette phase, la suite complete est devenue
  intermittente sous le parallelisme par defaut de Vitest (fichiers de
  test partageant les memes tables globales sans isolation) - reproduit
  et confirme deux fois. Corrige par `vitest.config.mts`
  (`fileParallelism: false`), pas en esperant que ca passe.
- **Balayage de sentinelle `code_massar`** : une sentinelle transite par
  le store de pseudonymisation PUIS par le job REEL
  (`src/etl/run.ts`, pas un appel manuel aux fonctions SQL), succes et
  echec, donnees ET journaux balayes - zero occurrence, dans les deux
  cas. Mutation testee manuellement (sentinelle inseree directement dans
  une colonne texte, confirmee detectee) avant d'etre retiree.
  `tests/deny/sentinel-code-massar-sweep.test.js`,
  `tests/deny/etl-job-pseudonymization-boundary.test.js`. Ferme un
  controle qui etait annonce depuis la redaction initiale de
  `003-grants.sql` comme devant etre inscrit dans
  `docs/phase0/controles-en-attente.md` "tant que ce test n'existe
  pas" - verifie par relecture directe de ce fichier que cette
  inscription n'avait en realite jamais ete faite (gap de suivi
  documentaire, pas une fausse promesse corrigee a temps).
- **Atomicite du job**, par DEUX interruptions reelles, pas simulees en
  surface : une erreur rattrapee (niveau inconnu sur la 2e ligne d'un
  run - la 1ere ligne, deja ecrite dans la transaction, reste annulee
  elle aussi) et une connexion tuee brutalement
  (`pg_terminate_backend`, sans aucun code de rattrapage applicatif -
  Postgres annule seul). `tests/deny/etl-job-atomicity.test.js`.
- **Fraicheur du job** : un run echoue pose `status='failed'`
  explicitement ; un run dont la connexion meurt avant meme cela reste a
  `'running'` pour toujours - les deux sans danger pour
  `v_latest_successful_etl_run` (filtre `status='success'`). Demontre
  explicitement qu'un `MAX(finished_at)` naif SANS ce filtre serait
  trompeur (le run echoue a un `finished_at` plus recent que le run
  reussi). `tests/deny/etl-job-freshness.test.js`.
- **Configuration du job** : variable manquante -> erreur immediate,
  nommant la variable exacte ; aucune valeur par defaut.
  `tests/deny/etl-job-env-validation.test.js`.
- **Lecture reelle depuis le gabarit de source** (apres correction des 3
  gaps de grants) : `tests/deny/etl-job-source-read.test.js` - lit
  reellement les colonnes ajoutees, sans erreur de permission.
- **`average_kind`, les 3 exigences du directeur de projet** :
  - contrainte `CHECK` verifiee directement en base (5 combinaisons
    testees, y compris une valeur invalide) ;
  - annulation de la migration ECRITE ET VERIFIEE AVANT d'etre
    rejouee - `down` a d'abord reellement echoue (`CREATE OR REPLACE
    VIEW` ne peut pas retirer une colonne, erreur Postgres 42P16),
    corrige, rejoue avec succes (schema exactement revenu a l'etat
    d'avant), puis `up` reapplique ;
  - isolation par unite pour les deux natures de moyenne, l'une contre
    l'autre. `tests/deny/student-average-kind-isolation.test.js`.
- **Idempotence du rechargement complet pour les DEUX natures** : deux
  executions successives du run COMPLET (notes + moyennes ensemble, pas
  les fonctions appelees a la main) donnant le meme resultat (aucune
  duplication, valeurs mises a jour) ; une moyenne generale disparue de
  la source est retiree par le run suivant, exactement comme une note.
  `tests/deny/etl-job-average-idempotency.test.js`.

**Resultat global** : `npx vitest run` - 146 tests, tous verts.
`npx tsc`/`npx eslint src tests` silencieux.

## 3. Ce qui reste ouvert

- **RESOLU - le controle d'apres du jour 2 avait rapporte 44 fonctions
  `SECURITY DEFINER` apparentes, chiffre gonfle par une confusion
  heritage-PUBLIC/octroi-nomme dans le test (`004-post-check.sql`,
  controle 6), corrigee le jour meme et verifiee par rejeu reel sur
  production.** Seules 10 fonctions sont effectivement accessibles,
  toutes par heritage PUBLIC (zero octroi nomme) - 7 `pgsodium`
  (gestion de cles/masquage), 2 `graphql` (version de schema).
  `dblink_connect_u` et `pgbouncer.get_auth` confirmes non accessibles.
  Aucune des 10 ne renvoie de donnees d'eleves ou d'enseignants - point
  signale au responsable de la source, non bloquant. Detail complet
  (les trois questions du directeur de projet et leurs reponses) dans
  `docs/phase0/signalement-etat-source.md`, section du 27/11/2026.
- Le job ETL n'a cependant toujours jamais lu une seule ligne reelle de
  la production - le premier chargement reel reste a faire, sous le
  controle du directeur de projet. Tout ce qui precede (section 2) est
  verifie contre un gabarit de source synthetique uniquement.
- **Phase 7 close cote construction (27/11/2026), les cinq points
  suivants restes ouverts acceptes par le directeur de projet.**
  Dossier complet du premier chargement reel (deploiement de la base
  applicative, reseaux Docker + test de connectivite negatif, sauvegarde/
  retour arriere, le chargement et ses verifications, criteres
  d'annulation) prepare dans
  `docs/phase7/dossier-premier-chargement-reel.md` - rien execute en
  production, meme principe que le dossier du role de lecture.
- **`\password` (pose interactive du mot de passe de
  `etl_source_reader_role`) jamais testee** - exige un terminal
  interactif, hors de portee de cette session.
- **RLS reelle de `dim_classes` sur la vraie source, non confirmee.** Le
  gabarit local reproduit une RLS active sans politique pour le role de
  lecture (trait mesure sur une AUTRE table lors du signalement du
  23/11/2026, reproduit ici par prudence) - `readSourceAverages` en
  depend pour resoudre l'unite d'une moyenne generale
  (`dim_classes.etablissement`). Si la vraie `dim_classes` a une RLS
  similaire, cette lecture renverra 0 ligne en production jusqu'a ce
  qu'une politique couvre `etl_source_reader_role` - a verifier au jour
  2, pas suppose.
- **Deux acces de lecture etendue preexistants sur la source**
  (`powerbi_readonly`, `supabase_read_only_user`) jamais assainis -
  **condition a part entiere avant toute donnee reelle a un
  utilisateur**, independante de ce dossier (`docs/phase0/
  controles-en-attente.md`).
- **Relecture de securite independante n°2** (authentification Google en
  situation reelle, sessions, CSRF, en-tetes, fuites) pas encore faite -
  prevue en Phase 9, avant toute donnee reelle.
- **9 tables de referentiels** : colonnes integralement accordees
  (decision confirmee), mais jamais lues par le job - aucun consommateur
  ne les utilise encore (elles servent des calculs, pas le chargement).
- **`ref_config_seuils`** (mentionnee par le directeur de projet comme
  deuxieme emplacement des seuils de reussite) hors catalogue et hors
  perimetre confirme - aucun grant, en attente d'un avenant.
- **`notes_composantes`, notion de "periode" non tranchee** -
  `semestre`/`code_evaluation` en tiennent lieu, a confirmer a l'usage,
  rien n'est devine ni accorde.
- **A7 (seuil de silence), A8 (refus d'etiqueter), A9 (tracabilite des
  alertes)** : actees au plan, non implementees - identifiees absentes
  du depot par la relecture de Phase 6, a construire en Phase 8 avec
  leurs propres tests.

## 4. Ce que la Phase 8 doit savoir

**Risque de double comptage - `average_kind`, le point le plus
important de cette section.** `student_averages` contient maintenant
DEUX natures de ligne, distinguees par la colonne `average_kind`
(`'subject'` : une moyenne par matiere, `subject_id` renseigne ;
`'general'` : la moyenne generale du semestre, `subject_id` NULL).
**Tout agregat (`AVG`, `COUNT`, un classement, un "effectif par
classe", une liste de surveillance) qui lit `student_averages` SANS
filtrer explicitement par `average_kind` comptera la moyenne de matiere
ET la moyenne generale ensemble, a tort** - une moyenne de matiere n'est
pas comparable a une moyenne generale, et les additionner ou les
compter dans le meme effectif n'a aucun sens metier. Verifie : aucune
vue existante (migration 9) n'agrege `student_averages` aujourd'hui -
ce risque n'est pas encore materialise, il attend la premiere requete
d'agregation de Phase 8. `average_kind` est expose dans
`v_student_averages` precisement pour que ce filtre soit possible des
le premier jour de Phase 8, pas decouvert apres coup.

**Fraicheur obligatoire.** Toute page Phase 8 affichant des donnees
chargees par ce job doit afficher la date du dernier run REUSSI
(`v_latest_successful_etl_run`, filtre `status='success'` - ne jamais
lire `MAX(finished_at)` directement sur `etl_load_runs`, un run echoue a
aussi un `finished_at`).

**A6 obligatoire.** Toute page de classement doit porter la mention
"capacite d'accompagnement, pas un diagnostic" - non encore implemente,
a construire en Phase 8.

**Invariant `code_massar`, deja construit et teste, a ne jamais
affaiblir.** Aucune fonction de la base applicative, aucune vue, aucun
futur endpoint ne doit jamais recevoir ni journaliser `code_massar`. Le
balayage de sentinelle (`tests/deny/sentinel-code-massar-sweep.test.js`,
`tests/deny/etl-job-pseudonymization-boundary.test.js`) doit rester vert
apres toute modification touchant au chargement ou a l'affichage des
notes.

**Quarantaine, pas encore visible pour un operateur humain.**
`list_quarantine` existe (`EXECUTE` a `etl_loader_role`) mais rien
n'expose son contenu a un directeur ou a la direction generale - a
decider en Phase 8 si un ecran de suivi des lignes en quarantaine est
necessaire.

**A7/A8/A9 restent a construire**, avec leurs propres tests, avant de
considerer le module notes complet (voir section 3).
