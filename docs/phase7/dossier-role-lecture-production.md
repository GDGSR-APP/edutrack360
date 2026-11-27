# Dossier - creation du role de lecture dedie sur la base source (production)

**Statut : JOUR 1 ET JOUR 2 EXECUTES EN PRODUCTION (26 et 27/11/2026),
CONFORMES.** Jour 2 avait d'abord trouve un echec reel au controle
d'apres (44 fonctions `SECURITY DEFINER` apparentes) - **resolu par
rejeu reel apres correction du test** : seules 10 sont effectivement
accessibles a `etl_source_reader_role`, toutes par heritage PUBLIC, et
aucune ne renvoie de donnees d'eleves ou d'enseignants (gestion de cles
`pgsodium` et version de schema `graphql` - detail complet dans
`docs/phase0/signalement-etat-source.md`, section du 27/11/2026). Point
signale au responsable de la base source, non bloquant pour ce
dossier. Scripts prepares et verifies par execution reelle sur un
gabarit de
source local (conteneur PostgreSQL 15 jetable, detruit apres chaque
execution, topologie de roles reproduite d'apres la mesure reelle du
directeur de projet). Cette session n'a JAMAIS eu de connexion a la base
source de production et n'en aura jamais (rappel explicite du directeur
de projet) - le jour 1 a ete execute par le directeur de projet
lui-meme, les sorties ci-dessous lui sont rapportees telles quelles, pas
observees directement par cette session.

**Mise a jour (2026-11-26) : le catalogue colonne par colonne reel des 14
tables a ete obtenu** (`docs/phase7/catalogue-source.txt`) et tous les
`<PLACEHOLDER>` de colonne de `003-grants.sql`/`004-post-check.sql` ont
ete remplaces par les vrais noms. **Le dossier n'est plus bloque par
l'absence de catalogue.** Deux decisions du directeur de projet
(2026-11-26), en reponse au rapport de gaps/ambiguites issu de ce
catalogue, restent a noter avant le jour 2 :

- une **liste d'exclusion explicite** de 4 colonnes (`statut_ebs`,
  `dossier_ebs`, `cohorte`, `nouveau_arrivant`, sur `dim_eleves` ET
  `dim_classes`) - probablement une donnee de sante/handicap sous la loi
  09-08, jamais accordee sans decision ecrite distincte et avis legal
  (section 0, point 7, nouvelle) ;
- le chargement se fera par **recharge complete de l'annee scolaire en
  cours**, pas en incremental (section 0, points 2/6) - deux tables
  n'ont aucune colonne d'horodatage exploitable, le volume (3-4 imports/
  mois) permet cette approche.

Les six scripts lies (`002`, `003`, `004`, `001a`, `001b`,
`000-snapshot-catalogue.sql`) sont executes par le directeur de projet
lui-meme, sur deux jours distincts : jour 1 creation du role (sans
droit), jour 2 octroi des droits puis controle d'apres-grant.

L'autorisation ecrite prealable est donnee (confirmation du directeur de
projet, 2026-11-25) - la porte de la Phase 0 pour cette operation est
franchie. Le brouillon `docs/phase0/autorisation-etl-source-lecture.md`
reste marque BROUILLON/non envoye dans sa forme de demande ecrite au
responsable de la base source ; ceci ne bloque pas la preparation
technique ci-dessous. Son texte a ete amende par le directeur de projet
(section 0, point 1) pour distinguer explicitement le perimetre lu a la
source du perimetre de la base applicative.

## Fichiers

| Fichier | Role | Depend de la cartographie A5 (section 0) |
|---|---|---|
| `infra/prod-etl-reader/002-create-role.sql` | Jour 1 : cree le role, sans aucun droit - **EXECUTE EN PRODUCTION, 26/11/2026, CONFORME** | Non |
| `infra/prod-etl-reader/003-grants.sql` | Jour 2 (partie 1) : octroie les droits colonne par colonne | **Oui** |
| `infra/prod-etl-reader/004-post-check.sql` | Jour 2 (partie 2) : controle d'apres-grant, connecte comme le role | **Oui** (meme cartographie que 003) |
| `infra/prod-etl-reader/001a-rollback-grants-only.sql` | Retire tous les droits, conserve le role | Non |
| `infra/prod-etl-reader/001b-rollback-drop-role.sql` | Supprime le role lui-meme | Non |
| `infra/prod-etl-reader/000-snapshot-catalogue.sql` | Lecture seule - snapshot du catalogue de droits + pre-controles (`rolsuper`, version, event triggers), a executer sur la vraie source a quatre moments | Non |
| `infra/prod-etl-reader/local-verify/` | Protocole de verification locale reproductible (gabarit synthetique + script d'execution) - voir plus bas | - |

## Execution sous `supabase_admin` (mesure du directeur de projet, 05/11/2026)

**`postgres` n'est PAS superutilisateur sur cette instance (`rolsuper =
f`) ; seul `supabase_admin` l'est.** Tous les scripts qui exigent le
superutilisateur (`002`, `003`, `001a`, `001b`) doivent donc etre
executes **sous `supabase_admin`, par connexion SQL directe dans le
conteneur** - pas via le chemin habituel de l'application (qui passe
vraisemblablement par `postgres`, potentiellement via un pooler de
connexions qui n'autorise pas `supabase_admin`).

**Est-ce que cela change une etape ? Non dans la logique des scripts, oui
dans qui les execute et comment :**

- Aucun script ne nomme `postgres` explicitement - le garde-fou de
  `001a`/`001b` verifie `rolsuper` a l'execution, quel que soit le role
  connecte. Rien a changer dans leur logique.
- **Teste reellement avec `postgres` lui-meme** (pas un role jetable) :
  `001a` et `001b`, executes directement en tant que `postgres`,
  refusent tous les deux avec le message du garde-fou, avant meme
  d'atteindre `DROP OWNED BY`.
- Point non teste par cette session, a verifier au moment de la
  connexion reelle : `\password` (pose interactive du mot de passe, sans
  echo) exige un terminal interactif - ne peut pas etre mis dans un
  fichier execute par `psql -f`. Le protocole local utilise `ALTER ROLE
  ... LOGIN PASSWORD '...'` en une seule commande pour automatiser le
  test, ce que `002-create-role.sql` interdit explicitement pour la
  production.
- `infra/prod-etl-reader/000-snapshot-catalogue.sql` ajoute un
  pre-controle en lecture seule que le directeur de projet devrait
  executer avant le jour 1 : `current_user`/`rolsuper` du compte reel
  utilise, `server_version`, et la liste des event triggers DDL
  (`pg_event_trigger`) - un event trigger sur `ddl_command_start`/
  `ddl_command_end` pourrait intercepter `GRANT`/`REVOKE` de maniere
  inattendue ; Supabase en installe pour certains usages internes, pas
  verifie comme absent ici.

**Resultat reel des pre-controles du jour 1 (directeur de projet,
26/11/2026), sur la vraie source, lecture seule :**

- `supabase_admin` : `rolsuper = t`, `rolcreaterole = t`. Confirme
  superutilisateur, comme mesure le 05/11/2026.
- PostgreSQL **15.8**.
- **Neuf event triggers DDL, tous actifs, tous d'origine Supabase**
  (`pgrst_ddl_watch`, `pgrst_drop_watch`, `graphql_watch_ddl`,
  `graphql_watch_drop`, `issue_pg_net_access`, `issue_pg_graphql_access`,
  `issue_graphql_placeholder`, `issue_pg_cron_access`,
  `pgsodium_trg_mask_update`) - **aucun etranger a la pile**. Le risque
  signale plus haut (event trigger interceptant `GRANT`/`REVOKE` de
  maniere inattendue) est donc ecarte pour ce qui est connu de la source
  a ce jour : les neuf sont des mecanismes internes Supabase documentes,
  pas un controle ajoute par un tiers.

## 0. Points a lever AVANT le jour 2 (pas avant le jour 1)

### Point 1 - `code_massar` et le texte de l'autorisation (RESOLU, 2026-11-25)

**Confirme par le directeur de projet (2026-11-25) :** `code_massar` est
a la fois la cle unique de `dim_eleves` (14 581 valeurs distinctes pour
14 581 lignes, aucun doublon) ET l'identifiant national de l'eleve - ce
n'est PAS deux colonnes distinctes. Elle se retrouve dans
`notes_matieres`, `notes_composantes`, `moyennes_semestrielles_officielles`,
`moyennes_generales_annuelles`, `notes_regionales`, `hist_moyennes_1BAC`
et `dim_classes`.

**L'autorisation ecrite a ete amendee (confirme par le directeur de
projet, 2026-11-25) : le texte signe distingue desormais explicitement
deux perimetres** - ce que le role peut LIRE a la source (inclut
`code_massar`, requis par la jointure), et ce qui entre dans la base
APPLICATIVE (ne contient jamais `code_massar`, seulement le code opaque).
**Plus de contradiction entre le texte signe et ce que `003-grants.sql`
accorde - ce point n'est plus bloquant.**

**Ce que cela implique, verifie point par point :**

- L'ETL a legitimement besoin de lire `code_massar` depuis la SOURCE :
  pour joindre les tables entre elles, et pour alimenter la table de
  correspondance pseudonymisation (hors base applicative,
  `docs/architecture/topologie-reseau.md`). Ce n'est pas une violation de
  A5 - A5 regit ce qui entre dans la base APPLICATIVE, pas ce que l'ETL
  lit sur la source.
- **L'invariant reel, que NI `003-grants.sql` NI `004-post-check.sql` ne
  peuvent garantir a eux seuls** : `code_massar` ne doit JAMAIS atteindre
  la base applicative, sous aucune forme - seul le code eleve OPAQUE,
  aleatoire, non calculable (`student_code`, A5) y entre. **Construit et
  teste (Phase 7, depot EduTrack360, 2026-11-26)**, PAS par ce dossier
  qui ne couvre que la lecture depuis la source : store de
  pseudonymisation separe (`get_or_create_student_code`, conteneur
  distinct, `app_role` n'y a aucune route) ; fonctions de chargement
  (`load_grade`/`load_student_average`) qui ne recoivent jamais
  `code_massar` en parametre ; `tests/deny/sentinel-code-massar-sweep.test.js`,
  qui fait transiter une sentinelle par ce chemin puis balaie toutes les
  colonnes texte de la base applicative, decouvertes depuis le catalogue -
  zero occurrence, verifie par execution.
- **Ce que ce dossier a corrige en consequence** : le placeholder
  s'appelle desormais `<COLONNE_CODE_MASSAR>`, jamais `<COLONNE_STUDENT_CODE>`
  - dans ce projet, `student_code` designe EXCLUSIVEMENT le code opaque
  de la base applicative ; reutiliser ce nom pour `code_massar` aurait ete
  une confusion dangereuse, le genre d'erreur que ce dossier existe pour
  eviter. Le controle "colonne sensible refusee" de `004-post-check.sql`
  ne teste plus "identifiant national" comme colonne a refuser (puisque
  `code_massar`, qui EST l'identifiant national, est desormais
  intentionnellement accorde) - il teste prenom/nom/date de naissance,
  qui restent des colonnes distinctes, toujours refusees.

### Point 2 - Perimetre des tables (RESOLU, 2026-11-25 ; catalogue colonne par colonne obtenu et applique le 2026-11-26)

**Confirme par le directeur de projet (2026-11-25), 14 tables pour le
module notes**, et desormais **toutes cataloguees colonne par colonne**
(`docs/phase7/catalogue-source.txt`, 2026-11-26) :

- `dim_eleves`, `dim_classes`, `notes_matieres`, `notes_composantes`,
  `moyennes_semestrielles_officielles` - tables "coeur".
- `ref_coefficients_matieres`, `ref_coefficients_evaluations`,
  `seuils_reussite`, `dim_matieres`, `dim_niveau`, `dim_evaluations`,
  `dim_semestre`, `dim_annee_scolaire`, `dim_etablissement` - tables de
  referentiels. **Decision confirmee (directeur de projet, 2026-11-26) :
  l'integralite de leurs colonnes est accordee**, ce sont des tables de
  configuration sans donnee individuelle - pas de restriction colonne par
  colonne comme pour les 5 tables "coeur".

**Hors perimetre pour l'instant** (avenant si besoin plus tard, confirme
par le directeur de projet) : `notes_regionales`,
`moyennes_generales_annuelles`, `hist_moyennes_1BAC`,
`hist_notes_matieres`, `hist_notes_examens`. **Nouvellement signale,
toujours hors perimetre** : le directeur de projet mentionne une table
`ref_config_seuils` (seuils de reussite, en plus de `seuils_reussite`) -
elle n'est NI dans le catalogue recu NI dans les 14 tables confirmees ;
aucun `GRANT` n'est ajoute pour elle, son catalogue et son ajout au
perimetre restent a obtenir (avenant), comme pour toute autre table hors
perimetre.

`003-grants.sql` et `004-post-check.sql` utilisent desormais les VRAIS
noms de table ET de colonne pour les 14 tables (plus de `<PLACEHOLDER>`
de colonne). Seul `<SCHEMA_PLACEHOLDER>` reste a completer - le catalogue
ne donne pas le nom du schema.

### Point 3 - Colonnes techniques par table (RESOLU par le catalogue reel, 2026-11-26 ; voir aussi points 5-7 ci-dessous)

Chaque table a bien SES PROPRES colonnes techniques, confirme par le
catalogue reel - pas une colonne technique partagee. Deux lacunes reelles
decouvertes a cette occasion sont traitees aux points 5 et 6 ci-dessous
(pas de colonne d'horodatage exploitable sur `dim_eleves` et
`moyennes_semestrielles_officielles`).

### Point 4 - Rattachement unite/niveau/classe de `dim_eleves` (RESOLU, 2026-11-26 - comportement normal, pas un gap)

Le catalogue reel a montre que `dim_eleves` n'a NI `unit_id`, NI
`level_id`, NI `class_id`. **Confirme par le directeur de projet
(2026-11-26) : c'est normal et attendu** - un eleve change de classe
chaque annee scolaire, le rattachement vit dans `dim_classes` PAR ANNEE
SCOLAIRE, pas dans `dim_eleves`. L'annexe A5 sera corrigee sur ce point
(imprecision de redaction du directeur de projet, pas une erreur de
perimetre). `dim_eleves` n'accorde donc legitimement que `code_massar` et
`id_eleve` (voir point 7 pour les colonnes explicitement exclues).

### Point 5 - Pas de colonne de "periode" sur `notes_composantes` (ouvert, non bloquant, a confirmer a l'usage)

`notes_composantes` n'a pas de `code_periode` (contrairement a
`notes_matieres`, qui en a une). **Decision du directeur de projet
(2026-11-26) : `semestre` et `code_evaluation` en tiennent lieu, a
confirmer a l'usage** - aucune des deux n'est accordee tant que ce n'est
pas confirme, rien n'est devine.

### Point 6 - Absence de colonne d'horodatage exploitable (RESOLU, 2026-11-26 - contrainte documentee, pas un gap a contourner)

`dim_eleves` n'a qu'un `created_at` (pas de `updated_at`) ;
`moyennes_semestrielles_officielles` n'a AUCUNE colonne d'horodatage.
**Decision du directeur de projet (2026-11-26) : le chargement de ces
tables se fera par RECHARGE COMPLETE de l'annee scolaire en cours, pas en
incremental** - les imports sont de l'ordre de 3 a 4 par mois, le volume
le permet. Ceci est une **contrainte documentee du dossier**, pas un
probleme a resoudre par ce dossier ni par une colonne de substitution.

### Point 7 - Liste d'exclusion explicite : donnee de sante/handicap (RESOLU, 2026-11-26 - decision la plus importante de cette revision)

Le catalogue reel a montre que `dim_eleves` ET `dim_classes` partagent,
au-dela des colonnes A5, les colonnes `statut_ebs`, `dossier_ebs`,
`cohorte`, `nouveau_arrivant`. **Decision du directeur de projet
(2026-11-26) : `statut_ebs` et `dossier_ebs` designent tres probablement
des eleves a besoins specifiques - une donnee de SANTE OU DE HANDICAP,
categorie plus protegee que les notes sous la loi marocaine 09-08
relative a la protection des donnees a caractere personnel.** `cohorte`
et `nouveau_arrivant` sont incluses dans la meme exclusion tant que leur
nature n'est pas etablie.

**Ces quatre colonnes ne sont accordees ni maintenant ni plus tard sans
une decision ecrite DISTINCTE de ce dossier et l'avis rendu sur le cadre
legal.** Trois mesures prises en consequence, toutes verifiees par
execution reelle :

- `003-grants.sql` documente la liste d'exclusion explicitement en tete
  de fichier et a chaque site de `GRANT` concerne (`dim_eleves`,
  `dim_classes`).
- `004-post-check.sql` porte un controle DEDIE (1ter) qui **ECHOUE** (pas
  seulement un `CONSTAT`) si le role y a acces, par grant explicite ou
  par heritage - different du controle d'heritage general (1bis), qui ne
  fait que signaler sans refuser.
- Le gabarit local (`000-setup-standin-source.sql`) recree ces quatre
  colonnes pour que le controle 1ter soit exerce par execution reelle
  (Mutation 7 du protocole de verification, pas seulement suppose
  fonctionner par construction).

### Point 8 - `moyennes_semestrielles_officielles` appartient a `postgres`, pas a `supabase_admin` comme les 13 autres (RESOLU, 2026-11-26 - aucune etape distincte requise)

Releve par le directeur de projet lors des pre-controles du jour 1
(26/11/2026) : sur les 14 tables du perimetre confirme, 13 appartiennent
a `supabase_admin` et **une seule**, `moyennes_semestrielles_officielles`,
appartient a `postgres`.

**Question posee : seul le proprietaire peut accorder des droits sur une
table - cela impose-t-il une etape distincte dans `003-grants.sql` pour
cette table ?**

**Reponse, verifiee par execution isolee, pas supposee a partir de la
documentation seule** : non. La regle "seul le proprietaire accorde" a une
exception documentee en PostgreSQL - **un superutilisateur peut `GRANT`
sur un objet qu'il ne possede pas**, le controle d'ACL est entierement
contourne pour lui, au niveau table comme au niveau colonne. `supabase_admin`
EST superutilisateur (`rolsuper = t`, confirme par les deux mesures du
05/11/2026 et du 26/11/2026) - `003-grants.sql`, execute entierement sous
`supabase_admin`, peut donc accorder `SELECT` colonne par colonne sur
`moyennes_semestrielles_officielles` exactement comme sur les 13 autres
tables, sans etape distincte.

Verifie deux fois :

1. **Isolement, execution dediee a cette question precise** : un role
   superutilisateur accorde `GRANT SELECT (colonne)` sur une table
   appartenant a un AUTRE role (`ALTER TABLE ... OWNER TO` prealable) -
   succeeds reellement, confirme par relecture de
   `information_schema.column_privileges` apres coup.
2. **Generalisation deja couverte, sans le savoir, par le protocole de
   verification locale au complet** : dans le gabarit local, les 14
   tables sont TOUTES possedees par `postgres` (non-superutilisateur), et
   `supabase_admin` (superutilisateur) les accorde TOUTES depuis le
   debut de cette session - un cas plus general que celui de
   `moyennes_semestrielles_officielles` seule (desaccord de propriete sur
   une table contre quatorze), qui le couvre donc comme sous-cas. Chaque
   execution reussie de `003-grants-commit.sql` dans le protocole local
   est, retrospectivement, une demonstration repetee de ce point.

Aucune modification de `003-grants.sql` n'est necessaire pour ce point.

## 1. Script de creation du role - `002-create-role.sql` (jour 1)

Role seul, aucun placeholder, aucun droit. `NOLOGIN` (le `LOGIN` et le mot
de passe sont poses separement, via `\password`, APRES `003-grants.sql` -
GRANT ne requiert pas que le beneficiaire ait LOGIN). `NOSUPERUSER`,
`NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, `NOBYPASSRLS`,
`CONNECTION LIMIT 5`. A executer sous `supabase_admin` (voir section
dediee ci-dessus).

**Verifie par execution reelle** (voir protocole plus bas) : creation
idempotente, role confirme sans aucun droit ni attribut elargi.

## 2. Script d'octroi - `003-grants.sql` (jour 2, partie 1)

Structure par les 14 tables confirmees, toutes sous leur VRAI nom de
table ET de colonne (catalogue reel, 2026-11-26) : les 5 tables "coeur"
(`dim_eleves`, `dim_classes`, `notes_matieres`, `notes_composantes`,
`moyennes_semestrielles_officielles`) avec une liste de colonnes
restreinte a A5 ; les 9 tables de referentiels avec l'integralite de
leurs colonnes (decision confirmee, section 0 point 2). `GRANT USAGE ON
SCHEMA` + un `GRANT SELECT (colonne)` par colonne, jamais au niveau table
entiere, y compris `code_massar` (cle de jointure ET identifiant national
- voir section 0, point 1, resolu). **Quatre colonnes sont explicitement
exclues** (`statut_ebs`, `dossier_ebs`, `cohorte`, `nouveau_arrivant` -
section 0, point 7) : documentees en tete de fichier et a chaque site de
`GRANT` concerne, jamais accordees. `ROLLBACK` par defaut (verification a
vide avant de remplacer par `COMMIT`, jour 2 uniquement).

**Verifie par execution reelle** : dry-run (`ROLLBACK`) confirme sans
effet, puis execution reelle (`COMMIT`), toutes les colonnes des 14
tables appliquees sans erreur (82 lignes de droits ajoutees au diff du
protocole de verification, toutes mentionnant le role - voir plus bas).

## 3. Controle d'apres - `004-post-check.sql` (jour 2, partie 2)

A executer en se connectant **comme `etl_source_reader_role` lui-meme**,
jamais comme `supabase_admin` - c'est son perimetre reel qui doit etre
observe. Chaque controle est un bloc `DO` auto-verdictif (`RAISE WARNING`
en cas d'echec, `RAISE NOTICE 'PASS'` sinon). Volontairement sans
`ON_ERROR_STOP` : plusieurs controles s'attendent a une erreur 42501.

1. **Aucun GRANT SELECT au niveau TABLE** (scan de `relacl`, pas
   seulement `attacl`) - un GRANT au niveau table donnerait acces a
   TOUTES les colonnes d'un coup. Echec immediat si trouve.
2. **Perimetre de lecture EXPLICITE** (`aclexplode` filtre sur
   `etl_source_reader_role` nommement, pas `has_column_privilege` qui
   inclurait l'heritage) compare a la liste A5 dans les deux sens -
   `code_massar` y figure intentionnellement (section 0, point 1).
3. **Constat separe** (pas un echec de ce dossier) : colonnes lisibles
   par heritage (PUBLIC, autre role) au-dela des grants explicites - meme
   traitement que les fonctions `SECURITY DEFINER` (point 9). Les
   balayages de ce fichier qui parcourent toutes les relations de tous
   les schemas filtrent sur `has_schema_privilege(..., 'USAGE')` avant
   d'appeler `has_column_privilege`/`has_table_privilege` - **trouvaille
   reelle** : sans ce filtre, interroger le privilege sur une vue d'un
   schema sans USAGE pour le role leve une vraie erreur Postgres
   ("permission denied for schema"), qui interromprait le bloc entier.
3bis. **Controle DEDIE, qui ECHOUE (pas un simple constat) : la liste
   d'exclusion explicite** (`statut_ebs`, `dossier_ebs`, `cohorte`,
   `nouveau_arrivant` - section 0, point 7). Different du controle 3 :
   celui-ci refuse activement tout acces (explicite OU herite) a ces
   quatre colonnes, sur n'importe quelle table, plutot que de se
   contenter de le signaler. Ces colonnes sont probablement une donnee de
   sante/handicap sous la loi 09-08 - elles ne sont accordees qu'avec une
   decision ecrite distincte et un avis legal, jamais via une mise a jour
   normale de `003-grants.sql`.
4. **Le role lit REELLEMENT ce qu'il doit lire** : `EXISTS` par table A5
   (pas `count(*)`, qui scannerait une table de production entiere), pas
   seulement une privilege accordee - une RLS source sans politique pour
   ce role (`NOBYPASSRLS`) renverrait "rien de visible" malgre un GRANT
   correct. Distingue ce cas d'une table reellement vide via
   `pg_class.reltuples` (estimation, pas un compte exact) - **trouvaille
   reelle** : `reltuples` reste a 0 juste apres un `INSERT` sans
   `ANALYZE`/autovacuum, meme si la table n'est pas vide.
5. **Aucun droit d'ecriture**, effectif (heritage inclus).
6. **Aucun CREATE herite sur aucun schema.**
7. **Tentative d'ecriture reelle, refusee**, verifiee par le code
   d'erreur (`BEGIN`/`ROLLBACK` SQL explicites autour du bloc `DO`).
8. **Lecture refusee sur une colonne sensible nommee explicitement**
   (prenom, nom, OU date de naissance - PAS `code_massar`, intentionnellement
   accorde, voir section 0 point 1 et le commentaire en tete du fichier).
9. **Fonctions `SECURITY DEFINER`** : balayage par `pg_proc.prosecdef`.
   Si `EXECUTE` herite de `PUBLIC` est constate, ce dossier ne le corrige
   pas - a signaler dans `docs/phase0/signalement-etat-source.md`.
10. **Perimetre du role lui-meme** : aucune appartenance dans un sens ni
    dans l'autre, meme verification que celle ajoutee pour
    `auth_bootstrap_owner` suite a la relecture de Phase 6.

**Bugs reels trouves et corriges par l'execution, pas par relecture :**

- Les controles d'ecriture initialisaient leur tableau de resultat a
  `'{}'` (vide mais NON NULL) au lieu de `NULL` - `IF bad IS NOT NULL`
  echouait donc TOUJOURS, meme sans aucun droit d'ecriture. Corrige
  (`array_append` depuis `NULL`).
- Le bloc `DO` de la tentative d'ecriture tournait en autocommit : un
  `UPDATE` reussi par erreur n'aurait pas ete annule. Corrige par un
  `BEGIN`/`ROLLBACK` SQL explicite autour du bloc.

## 4. Scripts d'annulation - `001a-rollback-grants-only.sql` et `001b-rollback-drop-role.sql`

Deux fichiers separes. Aucun des deux ne nomme une table ou une colonne :
`DROP OWNED BY etl_source_reader_role` retire a lui seul tout ce qui a
ete accorde (USAGE schema + grants colonne/table, sur tous les schemas a
la fois).

**Garde-fous ajoutes et verifies par execution reelle :**

- **Garde-fou superutilisateur.** `DROP OWNED BY` exige d'etre
  superutilisateur OU proprietaire de chaque objet dont un droit est
  retire. Les deux fichiers verifient `rolsuper` AVANT de commencer et
  levent une `EXCEPTION` sinon. **Teste reellement avec `postgres`
  lui-meme** (le compte reel non-superutilisateur de la source, pas un
  role jetable) : refuse exactement comme attendu dans les deux fichiers,
  avant meme d'atteindre `DROP OWNED BY`.
- **Garde-fou propriete.** `DROP OWNED BY` SUPPRIME un objet possede, pas
  seulement ses droits. Les deux fichiers verifient la propriete (via
  `pg_class` et `pg_shdepend`) et levent une `EXCEPTION` si le role
  possede quoi que ce soit. **Teste reellement, les deux fichiers** : un
  role de test rendu proprietaire d'une table -> les deux refusent, la
  table existe toujours apres.

## Risque documente pour TOUTE operation future de gestion de droits sur cette base (pas seulement celle-ci)

**`REVOKE` d'un privilege au niveau TABLE efface aussi les privileges
COLONNE PAR COLONNE preexistants du meme role sur la meme table - meme
sans qu'aucun `GRANT` au niveau table n'ait jamais ete emis.** Ce n'est
pas une trouvaille de cette session : c'est un comportement documente de
PostgreSQL (`https://www.postgresql.org/docs/current/sql-revoke.html` :
"When revoking privileges on a table, the corresponding column
privileges (if any) are automatically revoked on each column of the
table, as well.") - confirme ici par deux tests isoles directs, pas
supposes a partir de la documentation seule :

1. `GRANT SELECT (a) ON t TO r; GRANT SELECT ON t TO r; REVOKE SELECT ON
   t FROM r;` -> la colonne `a` perd son `attacl`.
2. **Variante plus severe, sans GRANT table-level prealable** :
   `GRANT SELECT (a) ON t TO r; REVOKE SELECT ON t FROM r;` (aucun GRANT
   table-level n'a jamais existe) -> la colonne `a` perd quand meme son
   `attacl`.

**Consequence generale, au-dela de cette operation** : quiconque execute
un jour un `REVOKE SELECT ON <table> FROM etl_source_reader_role` sur
cette base - meme par prudence, meme en pensant qu'aucun droit de ce
type n'existe, meme sans savoir qu'un `GRANT` colonne par colonne est en
place - effacera silencieusement les grants A5 de ce role sur cette
table. La restauration n'est PAS un simple `REVOKE` inverse : il faut
rejouer `003-grants.sql` en entier (verifie en Mutation 2 du protocole de
verification, ci-dessous - la premiere version de ce test a elle-meme ete
prise en defaut par ce comportement). A garder a l'esprit pour toute
future administration de droits sur cette instance, pas seulement pour
`etl_source_reader_role`.

## Protocole de verification locale (reproductible) - `infra/prod-etl-reader/local-verify/`

`local-verify/run.sh` execute les CINQ FICHIERS REELS (catalogue de
colonnes reel desormais applique) contre un conteneur PostgreSQL 15
jetable, avec :

- une topologie de roles reproduisant la mesure reelle (`000a-setup-admin-roles.sql`) :
  `supabase_admin` SUPERUSER, `postgres` NOSUPERUSER - toutes les
  operations de jour 1/jour 2/rollback s'executent comme `supabase_admin`,
  jamais comme `postgres` ;
- un gabarit de source synthetique (`000-setup-standin-source.sql`),
  EXECUTE COMME `postgres` (non-super, proprietaire des tables - comme
  sur la source reelle), qui reproduit les 14 tables et colonnes REELLES
  (celles effectivement accordees par `003-grants.sql`, pas le catalogue
  complet) : `code_massar` comme cle ET colonnes PII distinctes (`nom`,
  `prenom`) ; les quatre colonnes de la liste d'exclusion explicite
  (`statut_ebs`, `dossier_ebs`, `cohorte`, `nouveau_arrivant`, section 0
  point 7) ; roles `anon`/`authenticated` avec des droits d'ecriture
  etendus ; une table sans RLS ; une table AVEC RLS active mais sans
  politique pour le role de lecture ; une fonction `SECURITY DEFINER`
  factice avec `EXECUTE` laisse a `PUBLIC` par defaut. Donnees
  entierement synthetiques (`MASSAR-FAKE-0001`, `Fake Student`).

`local-verify/column-map.sed` ne traduit plus que `<SCHEMA_PLACEHOLDER>`
(vers `public`) - tous les noms de COLONNE sont desormais les vrais noms,
dans le script comme dans le gabarit (section 0, points 2/3 resolus).
Conteneur et fichiers generes detruits apres chaque execution
(`bash run.sh`).

`run.sh` ne se contente pas d'afficher ce qui se passe : chaque attente
est une assertion reelle (`fail()` + arret en echec si elle n'est pas
satisfaite). Une premiere version du script affichait tout mais ne
pouvait jamais echouer (`grep ... || true` partout) - corrige : le script
sort avec un code non nul si une seule assertion echoue.

**Resultat de la derniere execution reelle (2026-11-26, catalogue reel
applique) : TOUTES LES VERIFICATIONS ONT REUSSI (code de sortie 0),
topologie `supabase_admin`/`postgres` incluse.**

- `000a` : `supabase_admin` confirme `rolsuper = t`, `postgres` confirme
  `rolsuper = f` apres la bascule - verifie par assertion, pas suppose.
- `002` : creation reussie sous `supabase_admin`, rejouee sans erreur
  (idempotent), role confirme sans droit.
- `003` : dry-run sans effet confirme (0 droit de colonne apres), puis
  execution reelle - toutes les colonnes des 14 tables (5 "coeur" + 9
  referentiels) appliquees sans erreur.
- `004`, execution de reference : 12 controles `PASS` (dont le controle
  dedie 3bis, liste d'exclusion explicite), exactement 3 `WARNING`
  attendus et confirmes par assertion : l'heritage `PUBLIC` sur la
  fonction `SECURITY DEFINER` factice ; le signal "RLS active" sur
  `dim_classes` ; l'echec operationnel qui en decoule.
- **Preuve de propriete, passe propre, AVANT toute mutation de test**
  (snapshot du catalogue - `relacl`, `attacl`, `proacl`, `nspacl`,
  `pg_auth_members` - avant/apres chaque etape, chaque assertion
  verifiee automatiquement) :
  - Apres `003` : **toutes** les 82 lignes ajoutees du diff mentionnent
    `etl_source_reader_role` (14 tables desormais accordees au lieu de
    5). Aucune ligne etrangere.
  - Apres `001a` : le diff contient EXACTEMENT 1 ligne (le role
    lui-meme, qui existe mais n'a plus aucun droit). Idempotent.
  - Apres `001b` : le diff est **VIDE**. Idempotent.
  - **Conclusion verifiee, pas supposee : aucun droit preexistant n'a ete
    modifie, a aucune etape.**
- **Sept mutations de preuve** (apres la passe propre ci-dessus, sur une
  recreation jetable du role) : colonne hors A5 (`nom`) ; `GRANT SELECT`
  au niveau TABLE entiere ; `UPDATE` colonne ; `DELETE` table ; `CREATE`
  herite sur un schema ; sens inverse, `REVOKE`/`GRANT` `PUBLIC EXECUTE`
  sur la fonction ; **colonne de la liste d'exclusion explicite
  (`statut_ebs`)**, qui fait echouer le controle dedie 3bis puis repasse
  `PASS` apres `REVOKE`. Chacune fait passer le controle correspondant de
  `PASS` a `ECHEC` puis retour a `PASS` apres correction, **verifie par
  re-execution reelle apres chaque correction**. Pour la mutation
  `UPDATE` : verifie en plus que la valeur reelle (`15.5`) est restee
  inchangee apres le test. Un constat separe (vue accessible par
  `PUBLIC`, avec `USAGE` sur son schema, dans un schema distinct)
  confirme que le controle 3 (heritage) le detecte sans faire echouer
  le controle 2 (perimetre explicite).
- **Cas limites, les deux fichiers de rollback, avec `postgres` lui-meme**
  (pas un role jetable) : role proprietaire d'un objet -> `001a` ET
  `001b` refusent par `EXCEPTION`, objet confirme toujours present ;
  `postgres` executant directement `001a`/`001b` -> refuse dans les deux
  cas, avant meme d'atteindre `DROP OWNED BY`.

**Bugs reels trouves et corriges par cette execution (pas par relecture) :**

1. Les balayages catalogue de `004` levaient une vraie erreur Postgres
   ("permission denied for schema") en rencontrant une vue d'un schema
   sans `USAGE` pour le role - corrige par un filtre
   `has_schema_privilege(..., 'USAGE')`.
2. Le controle de lecture reelle rapportait a tort "table probablement
   vide" au lieu de "RLS sans politique", parce que `pg_class.reltuples`
   reste a 0 juste apres des `INSERT` sans `ANALYZE` - corrige en
   ajoutant un `ANALYZE` explicite dans le gabarit de test.
3. La premiere version des mutations utilisait un simple `REVOKE` comme
   remise a zero apres le test "GRANT SELECT au niveau table" -
   insuffisant (voir "Risque documente" ci-dessus). Corrige : `REVOKE` la
   grant table-level PUIS rejouer `003-grants.sql` en entier.
4. Deux fautes de frappe dans les assertions du script de verification
   lui-meme, corrigees apres inspection des logs reels.

## Limites de cette verification (a lire avant de considerer le dossier clos)

- Le snapshot de catalogue ne couvre PAS `pg_database.datacl` (droits au
  niveau base), `pg_default_acl` (droits par defaut pour les objets
  futurs), ni `pg_type.typacl`. Aucun script de ce dossier ne les touche
  intentionnellement, mais ce n'est pas verifie par le snapshot.
- Le garde-fou de propriete (`001a`/`001b`) couvre les relations
  (`pg_class`) et les objets suivis par `pg_shdepend` avec `deptype='o'`
  (schemas, fonctions proprietaires). Teste reellement pour une table
  possedee ; pas teste pour un schema ou une fonction possedee -
  devrait fonctionner par construction (meme mecanisme), mais ce n'est
  pas une execution reelle de ce cas precis.
- `\password` n'a pas ete testee par cette session (exige un terminal
  interactif - voir la section "Execution sous supabase_admin").
- La liste des event triggers DDL de la vraie source n'est pas connue de
  cette session - `000-snapshot-catalogue.sql` le demande au directeur
  de projet comme pre-controle, pas suppose absent.

## Calendrier d'execution (rappel du directeur de projet)

- **Avant le jour 1** : executer les pre-controles en lecture seule de
  `000-snapshot-catalogue.sql` (identite/`rolsuper` du compte reel,
  version, event triggers), et consigner le resultat - **FAIT**, voir
  "Resultat reel des pre-controles du jour 1" plus haut.
- **Jour 1** : `002-create-role.sql`, sous `supabase_admin`, sur la base
  source, connexion SQL directe dans le conteneur. Commande exacte
  (remplacer `<NOM_CONTENEUR_POSTGRES>` par le nom reel du conteneur sur
  le VPS - cette session ne le connait pas et ne peut pas le deviner) :

  ```sh
  docker cp infra/prod-etl-reader/002-create-role.sql <NOM_CONTENEUR_POSTGRES>:/tmp/002-create-role.sql
  docker exec -it <NOM_CONTENEUR_POSTGRES> psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -f /tmp/002-create-role.sql
  ```

  **A verifier juste apres**, dans le meme `psql` (toujours connecte comme
  `supabase_admin`) :

  ```sql
  -- 1. Le role existe, sans AUCUN droit elargi, pas encore LOGIN.
  SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolcanlogin,
         rolreplication, rolbypassrls, rolconnlimit
  FROM pg_roles WHERE rolname = 'etl_source_reader_role';
  -- Attendu : une ligne, tous les booleens a false sauf... aucun a true,
  -- rolconnlimit = 5, rolcanlogin = false (LOGIN pose plus tard, jour 2).

  -- 2. Zero droit de table ou de colonne a ce stade.
  SELECT count(*) FROM information_schema.table_privileges WHERE grantee = 'etl_source_reader_role';
  SELECT count(*) FROM information_schema.column_privileges WHERE grantee = 'etl_source_reader_role';
  -- Attendu : 0 et 0 dans les deux cas.

  -- 3. N'appartient a aucun groupe, aucun groupe ne lui appartient.
  SELECT r.rolname FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
    JOIN pg_roles me ON me.oid = m.member WHERE me.rolname = 'etl_source_reader_role';
  SELECT me.rolname FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
    JOIN pg_roles me ON me.oid = m.member WHERE r.rolname = 'etl_source_reader_role';
  -- Attendu : aucune ligne dans les deux cas.
  ```

  Rejouer `002-create-role.sql` une seconde fois doit afficher "existe
  deja" (idempotence) sans modifier aucun des trois resultats ci-dessus.

  **EXECUTE EN PRODUCTION LE 26/11/2026, CONFORME - sorties observees par
  le directeur de projet, rapportees telles quelles :**

  - `etl_source_reader_role` cree. Tous les attributs de role a `f`
    (`rolsuper`, `rolcreatedb`, `rolcreaterole`, `rolcanlogin`,
    `rolreplication`, `rolbypassrls`) - en particulier `rolcanlogin = f`,
    conforme a `NOLOGIN` pose par le script, LOGIN volontairement pas
    encore active.
  - `rolconnlimit = 5`, conforme a `CONNECTION LIMIT 5`.
  - Zero droit de table et zero droit de colonne
    (`information_schema.table_privileges`/`column_privileges` : 0
    ligne chacune).
  - Aucune appartenance de groupe dans les deux sens (ni membre d'un
    autre role, ni aucun autre role membre de lui).
  - Rejeu idempotent confirme : seconde execution -> "existe deja",
    aucun des resultats ci-dessus modifie.

  **Jour 1 clos. Prochaine operation de production : jour 2, le
  27/11/2026** (regle du directeur de projet : une modification de
  production par jour).
- **Jour 2 - EXECUTE LE 27/11/2026, CONFORME.** `003-grants.sql`
  applique (dry-run puis reel), `LOGIN` + mot de passe poses
  (`\password`, interactif, jamais dans un fichier - voir l'echange avec
  le directeur de projet sur la generation/conservation du mot de
  passe), `004-post-check.sql` execute connecte comme
  `etl_source_reader_role`. **Premier passage du controle 6 : echec
  apparent** (44 fonctions `SECURITY DEFINER` rapportees), du a une
  confusion heritage-PUBLIC/octroi-nomme dans le test, corrigee le jour
  meme. **Rejeu reel sur production, apres correction : 10 fonctions
  seulement accessibles (toutes par heritage PUBLIC, zero octroi
  nomme)** - 7 `pgsodium` (gestion de cles/masquage), 2 `graphql`
  (version de schema) ; `dblink_connect_u` et `pgbouncer.get_auth`
  confirmes non accessibles. Tous les autres controles sont passes, y
  compris le controle 3bis (liste d'exclusion explicite - `PASS`, aucun
  acces). Analyse complete dans
  `docs/phase0/signalement-etat-source.md`, section du 27/11/2026 -
  point signale au responsable de la source, non bloquant.
- `001a`/`001b` sont prets, verifies localement, utilisables a tout
  moment sous `supabase_admin` si une erreur doit etre annulee -
  comparer le resultat a un snapshot pris avec
  `000-snapshot-catalogue.sql` avant/apres.

## Ce que ce dossier ne fait pas

- Ne se connecte pas a la production, n'y a jamais ete connecte.
- N'invente aucun nom de colonne source - les gaps reels trouves en
  comparant le catalogue recu au gabarit precedent (rattachement
  classe/niveau absent de `dim_eleves`, `pass_threshold` absent de
  `dim_classes`, pas d'horodatage exploitable sur deux tables, pas de
  `code_periode` sur `notes_composantes`, `ref_config_seuils` hors
  catalogue) ont ete signales au directeur de projet plutot que devines,
  et tranches par lui (section 0, points 2 et 4 a 7).
- N'accorde jamais `statut_ebs`, `dossier_ebs`, `cohorte` ni
  `nouveau_arrivant` (section 0, point 7) - liste d'exclusion explicite,
  protegee par un controle dedie qui echoue (`004-post-check.sql`,
  controle 3bis), pas seulement documentee.
- Ne modifie aucun droit existant sur la base source (le signalement
  separe, `docs/phase0/signalement-etat-source.md`, reste le canal pour
  les constats deja mesures et pour tout heritage `PUBLIC` que
  `004-post-check.sql` remonterait sur la vraie source).
- N'a pas modifie `docs/phase0/autorisation-etl-source-lecture.md` -
  l'amendement du texte (section 0, point 1) a ete fait par le directeur
  de projet lui-meme.
- Ne touche pas, ne corrige pas, les deux acces de lecture etendue
  preexistants trouves par le directeur de projet le 26/11/2026
  (`powerbi_readonly`, `supabase_read_only_user` - voir
  `docs/phase0/signalement-etat-source.md` et
  `docs/phase0/controles-en-attente.md`) - leur assainissement est hors
  perimetre de ce dossier, mais devient une condition avant toute donnee
  reelle a un utilisateur, pas seulement un constat de securite generale.
