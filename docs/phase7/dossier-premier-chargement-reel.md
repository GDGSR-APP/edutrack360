# Dossier - premier chargement reel (production)

**Statut : PREPARATION, RIEN EXECUTE EN PRODUCTION.** Meme principe que le
dossier du role de lecture (`docs/phase7/dossier-role-lecture-production.md`) :
cette session prepare, le directeur de projet lit et execute lui-meme. Cette
session ne s'est connectee a aucune base de production, aucun VPS, aucune
instance Coolify, et ne le fera jamais.

Prealable technique deja construit et verifie localement (Phase 7, cote
construction) : `src/etl/` (job d'orchestration), la structure de chargement
(`etl_loader_owner`, 6 fonctions `SECURITY DEFINER`, `load_quarantine`,
`source_unit_mappings`), le store de pseudonymisation isole
(`infra/pseudonym-store/`), et le role de lecture source
(`etl_source_reader_role`, jour 1 et jour 2 executes et conformes - voir
`docs/phase7/dossier-role-lecture-production.md`). Rien de tout cela n'a
jamais touche une ligne de donnee reelle.

Ce dossier couvre les cinq points demandes, dans l'ordre : deploiement de la
base applicative, reseaux + test de connectivite negatif, sauvegarde/retour
arriere, le chargement lui-meme et ce qu'il faut verifier, les criteres
d'annulation.

**Point de vigilance (note par le directeur de projet, 27/11/2026,
DEUXIEME occurrence le meme jour)** : un bug reel trouve dans la
redaction de la verification 4.5.e comparait `u.code` (espace de noms
UNITE APPLICATIVE) a une valeur du namespace SOURCE
(`ECOLE_LAAYOUNE_PRIMAIRE`) - deux espaces de noms qu'on croit
comparables alors qu'ils ne le sont jamais directement, EXACTEMENT du
meme ordre que l'ecart de noms d'etablissements mesure plus tot ce
jour-la (section 4.1, 3 differences constantes entre
`dim_classes.etablissement` et `dim_etablissement.code_etablissement`).
**A chaque fois qu'une requete ou une comparaison traverse la frontiere
source/applicative, verifier EXPLICITEMENT de quel cote chaque valeur
vient avant de les comparer - ne jamais supposer qu'un meme mot
("Laayoune", "etablissement") designe la meme chaine exacte des deux
cotes.**

---

## 1. Deploiement de la base applicative en production

**Jamais deployee a ce jour.** Tout le travail de Phase 1 a 7 s'est fait
contre des conteneurs Postgres locaux et jetables. Il n'existe aucune base
applicative reelle, nulle part, avant cette etape.

### 1.1 Conteneur Coolify dedie

- Creer un nouveau service Postgres dedie sur Coolify (version 15, pour rester
  coherent avec tout ce qui a ete verifie localement - `infra/docker-compose.test.yml`
  utilise `postgres:15-alpine`). Un conteneur a lui, pas partage avec un autre
  usage.
- L'attacher **uniquement** au reseau `reseau-base-applicative` (voir section
  2) - jamais a `reseau-etl`, jamais directement expose sur un port de l'hote
  Docker (verifie a la section 2, test 8).
- Ne PAS activer de port publie sur l'hote pour ce service dans Coolify - seul
  le reseau Docker interne doit y donner acces.

### 1.2 Mise en place du schema

Dans cet ordre exact, verifie par execution locale tout au long de la Phase 7.

**Revise (01/12/2026)** : `edutrack_app_net` est interne, donc ces commandes
ne partent plus de l'hote. Elles s'executent dans des conteneurs
ephemeres attaches a ce reseau (section 1.5). [GDServer], depuis le
checkout `~/edutrack360-build` :

```sh
# Secret saisi masque, jamais en argument (section 1.5)
read -rs DB_URL && export DB_URL          # URL superutilisateur de la base applicative

# 1. Roles de cluster - DOIT preceder toute migration (GRANT echoue sinon,
#    "role ... does not exist" - meme lecon que infra/restore-database.sh).
#    VOIR LE POINT OUVERT CI-DESSOUS AVANT D'EXECUTER.
docker run --rm --network edutrack_app_net -e DB_URL \
  -v "$PWD/infra:/sql:ro" "$PG_IMAGE" \
  sh -c 'psql "$DB_URL" -v ON_ERROR_STOP=1 -f /sql/bootstrap-roles.sql'

# 2. Migrations de schema (node-pg-migrate, meme version que le depot).
DATABASE_URL="$DB_URL" docker run --rm --network edutrack_app_net -e DATABASE_URL "edutrack-migrations:$SHA" up
#    (Le prefixe DATABASE_URL=... place la valeur dans l'ENVIRONNEMENT du
#    client docker, et -e DATABASE_URL, nom seul, la transmet. Ne jamais
#    ecrire -e DATABASE_URL="$DB_URL" : la valeur apparaitrait dans les
#    arguments du processus docker, visibles par ps sur l'hote.)

unset DB_URL
```

**POINT OUVERT, a trancher avant l'etape 3 du recapitulatif (anterieur aux
reseaux, trouve en preparant cette section)** : `infra/bootstrap-roles.sql`
attend quatre variables psql de mot de passe :
- `schema_owner_password` ;
- `app_role_password` ;
- `etl_loader_role_password` ;
- `test_rls_probe_password`.

L'ancienne commande ne les fournissait pas. `CREATE ROLE ... PASSWORD
:'app_role_password'` aurait echoue, et sans `ON_ERROR_STOP` la suite du
script aurait continue sur des roles absents. Les passer par `-v` mettrait
des mots de passe en argument, ce que la section 1.3 interdit.

De plus, le script cree `test_rls_probe` avec `LOGIN`. C'est un role de
test, qui ne devrait pas exister en production.

Deux decisions sont donc a prendre par le directeur de projet :
- comment fournir ces mots de passe sans argument : par exemple
  `\getenv` de psql 15, ou un mot de passe initial aleatoire immediatement
  remplace par `\password` ;
- s'il faut une variante de production du script sans `test_rls_probe`.

Rien n'est change dans le script tant que ce n'est pas decide.

**Point reel trouve en verifiant ce dossier par execution, pas suppose** : ce
projet n'a jamais eu de script de build/execution pour `src/etl/` en
production. `tsconfig.json` est configure `"module": "commonjs"` mais
`"noEmit": true` - il n'y a pas de sortie compilee par defaut, et il n'y a ni
`tsx` ni `ts-node` dans les dependances pour executer le `.ts` directement
(confirme par execution : `node --experimental-strip-types src/etl/cli.ts`
echoue, `package.json` declare `"type": "commonjs"` alors que le code source
utilise la syntaxe `import`/`export`). La commande qui fonctionne reellement,
verifiee par execution complete contre les conteneurs de test locaux
(compilation + lecture + ecriture reelles, run reussi observe) :

```sh
npx tsc --project tsconfig.json --outDir dist --module commonjs --noEmit false --declaration false
node dist/etl/cli.js "<annee-scolaire>"
```

**En production (01/12/2026)**, cette compilation n'est plus lancee a la
main : `infra/etl/Dockerfile` (cible `build`) execute exactement la meme
commande `tsc`, dans `/app`, a cote de `node_modules`. L'image `etl` ne
garde que `dist/` et les dependances d'execution. Voir les sections 1.5
et 4.4.

Le dossier `dist/` doit etre construit **a l'interieur du depot** (pas dans un
repertoire externe) pour que la resolution de `node_modules` fonctionne - verifie
par execution (une premiere tentative vers un repertoire externe a echoue avec
`Cannot find module 'pg'`).

### 1.3 Roles applicatifs reels

Au deploiement, `infra/bootstrap-roles.sql` cree tous les roles (`app_role`,
`etl_loader_role`, `etl_loader_owner`, `edutrack_schema_owner`, etc.) **sans
mot de passe ni LOGIN** par defaut pour la plupart - seuls les roles qui se
connectent reellement depuis l'exterieur du cluster (`app_role`,
`etl_loader_role`, le role utilise par le portail) ont besoin de `LOGIN` +
mot de passe poses separement, **avec la meme discipline que pour
`etl_source_reader_role`** (jour 2, role de lecture) : `\password` interactif,
jamais un mot de passe en argument de ligne de commande, jamais dans un
fichier commite ni sur le serveur. Les secrets vivent uniquement dans les
variables d'environnement du conteneur Coolify (ETL) et du portail -
jamais dans ce depot.

### 1.4 Store de correspondance de pseudonymisation

Conteneur separe (`infra/pseudonym-store/bootstrap.sql`), attache
**uniquement** a `reseau-store` (`edutrack_store_net`, `--internal`). Il
n'est jamais attache a `reseau-etl`, `reseau-base-applicative` ni
`reseau-portail`. Isolation PHYSIQUE : le role `app_role` n'existe
simplement pas dans ce conteneur. Le store n'a **aucune sortie** depuis la
revision du 01/12/2026. Voir
`docs/architecture/adr-0003-structure-de-chargement-etl.md`, section
"Revision du 01/12/2026".

### 1.5 Acceder a la base et au store depuis GDServer (reseaux internes)

**Ajoute le 01/12/2026.** `edutrack_app_net` et `edutrack_store_net` sont
internes : l'hote ne peut pas joindre la base ni le store. Toute operation
sur eux s'execute donc dans un **conteneur ephemere attache au reseau
concerne**. Cela vaut pour les migrations, le SQL d'administration, la
sauvegarde, la restauration et le job ETL.

**Preparation, une fois [GDServer]** : construire les images depuis un commit
precis et valide du depot, jamais depuis une copie de travail locale.

```sh
git clone https://github.com/GDGSR-APP/edutrack360.git ~/edutrack360-build
cd ~/edutrack360-build && git checkout <sha-valide-par-le-directeur-de-projet>
SHA=$(git rev-parse --short HEAD)
docker build -f infra/etl/Dockerfile --target etl        -t "edutrack-etl:$SHA" .
docker build -f infra/etl/Dockerfile --target migrations -t "edutrack-migrations:$SHA" .
PG_IMAGE=<image exacte de la base applicative, tag complet, ex. postgres:15.x-alpine>
```

`infra/etl/Dockerfile` a ete verifie par construction locale (01/12/2026,
poste du developpeur, sans reseau ni secret) :
- les deux cibles se construisent ;
- sans variables, le job echoue immediatement en nommant les trois
  variables manquantes (code 1) ;
- il s'execute sous l'utilisateur `node`, et l'image `etl` ne contient
  aucune dependance de developpement ;
- l'image `migrations` contient les 17 migrations.

Il n'a pas ete verifie contre une base : c'est l'objet des etapes du
recapitulatif. `PG_IMAGE` doit avoir la meme version majeure que la base
(15), sinon `pg_dump` refuse.

**Discipline des secrets dans ce schema** :
- saisie masquee `read -rs VAR && export VAR` ;
- passage au conteneur par `-e VAR`, **nom seul** : Docker reprend la
  valeur dans l'environnement du shell. Pour renommer, utiliser
  `NOM="$AUTRE" docker run -e NOM ...`, et **jamais** `-e NOM="$AUTRE"`,
  qui mettrait la valeur dans les arguments du processus `docker`,
  visibles par `ps` ;
- dans le conteneur, toujours entre apostrophes (`sh -c '... "$VAR" ...'`),
  pour que la valeur soit developpee dans le conteneur et jamais dans la
  ligne de commande de l'hote ;
- `unset` des la fin.

Une valeur reste visible dans `docker inspect` tant que le conteneur
existe. D'ou `--rm` pour les clients, et `docker rm` immediat pour le job
(section 4.4). Aucun fichier de secrets n'est cree sur le serveur, ce qui
est conforme a la section 1.3.

**Client SQL generique** (exemple : base applicative) :

```sh
docker run --rm -i --network edutrack_app_net -e DB_URL "$PG_IMAGE" \
  sh -c 'psql "$DB_URL" -v ON_ERROR_STOP=1'
```

Pour le store, remplacer le reseau par `edutrack_store_net`.

---

## 2. Reseaux Docker et test de connectivite negatif

Cahier des charges complet : `docs/architecture/topologie-reseau.md`, qui
fait foi (revision du 01/12/2026, quatre reseaux).
**Document d'execution : `infra/reseaux-docker/etape-1-reseaux-et-tests.md`**
(commandes, machine d'execution de chacune, temoins positifs, archivage).
Resume operationnel ici.

### 2.1 Quatre reseaux a creer, sur GDServer

**Revise (01/12/2026, changement de conception)** : le store quitte
`reseau-etl` pour son propre reseau interne. `reseau-etl` doit sortir vers
la source, et le store heritait de cette sortie.

| Reseau (topologie) | Nom Docker sur GDServer | Qui y est attache |
|---|---|---|
| `reseau-portail` | `edutrack_portail_net` | Portail (API + UI) |
| `reseau-base-applicative` | `edutrack_app_net` (`--internal`) | Base applicative (seule, en permanence) ; portail (en plus de `reseau-portail`) ; ETL (seulement pendant un run) |
| `reseau-etl` | `edutrack_etl_net` | ETL seul (en permanence, meme a l'arret - c'est son reseau propre, avec sortie vers la Supabase source) |
| `reseau-store` | `edutrack_store_net` (`--internal`) | Store de pseudonymisation (seul, en permanence) ; ETL (seulement pendant un run) |

Les reseaux qui font foi sont ceux de GDServer, jamais ceux du poste. La pile
Supabase n'est ni modifiee ni redeployee : elle n'apparait que comme cible
d'essais de connexion.

### 2.2 Batterie de tests de connectivite negatifs - 8 tests

**Revise (01/12/2026)** : la batterie compte **8 tests**, et non plus cinq.
Le chiffre cinq venait de ce dossier, pas de la topologie. Les six paires
demandees par le directeur de projet sont couvertes, ainsi que les deux
controles de `topologie-reseau.md` qu'elles ne couvraient pas.

| # | Paire | Etat(s) | Attendu |
|---|---|---|---|
| 1 | portail -> store | hors run et pendant un run | echec |
| 2 | portail -> Supabase source | hors run | **succes, non conforme par conception** |
| 3 | base applicative -> store | hors run et pendant un run | echec |
| 4 | base applicative -> Supabase source | hors run | echec |
| 5 | store -> Supabase source et sortie internet | hors run et pendant un run | echec |
| 6 | ETL hors execution -> base applicative et store (doit etre detache) | hors run seulement | echec |
| 7 | ETL -> portail | hors run | echec |
| 8 | base applicative et store : aucun port publie sur l'hote | indifferent (phase B) | sortie vide |

L'etat "pendant un run" est simule par une doublure attachee a
`edutrack_etl_net`, `edutrack_app_net` et `edutrack_store_net`, jamais par
le vrai job ETL.

Deux phases :
- **phase A**, avant tout deploiement, contre des cibles doublures :
  **11 executions** ;
- **phase B**, apres deploiement de la base, du store et du portail et avant
  le premier chargement, contre les conteneurs reels : **12 executions**.
  Elle est precedee d'un inventaire des reseaux de chaque conteneur, et
  d'une verification que l'environnement du portail ne contient aucune
  variable d'identifiant de la source ou du store.

Chaque test negatif est accompagne d'un temoin positif, et chaque cible
conteneur est testee par son nom et par son IP. Un temoin en echec rend la
phase invalide, pas conforme.

**Seules les variantes par IP (`-ip`, et `-gw` vers la passerelle de
l'hote) prouvent l'isolation.** Les variantes par nom (`-nom`) n'attestent
que le cloisonnement DNS : le DNS de Docker ne resout un nom que depuis un
reseau partage, donc leur echec ne prouve jamais la fermeture du chemin.

La phase A commence par un releve d'etat de GDServer (bloc 0), et dispose
d'un bloc d'annulation complete (bloc 10) qui supprime les quatre reseaux et
toute sonde orpheline, puis compare l'etat obtenu au releve. Le bloc 9 ne
fait que nettoyer les sondes : ce n'est pas un retour arriere. Modele de
rapport : `infra/reseaux-docker/modele-rapport-tests-reseau.md`.

**Pour les tests 1 et 3 a 7, un code de sortie != 0 est le resultat
ATTENDU et CONFORME** - a l'inverse d'un test fonctionnel ordinaire, ici
c'est l'echec qui valide l'isolation. Le test 8 est conforme si sa sortie
est vide.

**Test 2, risque residuel assume (decision du directeur de projet,
01/12/2026)** : le portail doit sortir vers Google pour l'authentification
Workspace, donc `edutrack_portail_net` n'est pas interne. Deux controles
compensatoires, detailles dans la topologie :
- le portail ne detient aucun identifiant de la source ;
- `app_role` n'a aucun GRANT table direct (A1).

**Limite a noter explicitement** : le sens "la source Supabase essaie de
nous atteindre" n'est pas testable depuis l'interieur de nos reseaux Docker.
C'est une question de pare-feu de GDServer, hors du champ de cette batterie.

**Archiver le resultat de chaque phase** (sortie brute complete) avant de
considerer ce controle - en attente depuis la Phase 0
(`docs/phase0/controles-en-attente.md`) - comme demontre.

---

## 3. Sauvegarde avant chargement et retour arriere

### 3.1 Sauvegarde, avant toute execution du job

**Revise (01/12/2026)** : `edutrack_app_net` est interne. La sauvegarde
part donc d'un conteneur ephemere attache a ce reseau, et non de l'hote
(decision validee par le directeur de projet ; schema general en section
1.5). [GDServer] :

```sh
SAUV_DIR=/srv/edutrack-sauvegardes          # hors depot, hors conteneur de la base
sudo mkdir -p "$SAUV_DIR" && sudo chown "$(id -u):$(id -g)" "$SAUV_DIR" && chmod 700 "$SAUV_DIR"
SAUV_FICHIER="sauvegarde-avant-premier-chargement-$(date +%Y%m%d-%H%M).dump"

read -rs DB_URL && export DB_URL            # URL SUPERUTILISATEUR de la base applicative
docker run --rm --network edutrack_app_net -e DB_URL -e SAUV_FICHIER \
  --user "$(id -u):$(id -g)" -v "$SAUV_DIR:/sauvegardes" "$PG_IMAGE" \
  sh -c 'pg_dump --format=custom --file="/sauvegardes/$SAUV_FICHIER" "$DB_URL" && echo "Sauvegarde ecrite : $SAUV_FICHIER"'
unset DB_URL

# Controle immediat : le fichier est lisible et son contenu liste (sans donnees).
docker run --rm --network none -v "$SAUV_DIR:/sauvegardes:ro" "$PG_IMAGE" \
  pg_restore --list "/sauvegardes/$SAUV_FICHIER" | head -20
ls -l "$SAUV_DIR/$SAUV_FICHIER"
```

`pg_dump --format=custom` reprend exactement ce que fait
`infra/backup-database.sh`. Le script n'est pas appele tel quel, parce qu'il
prend l'URL en argument : il resterait valable en local, mais pas ici
(section 1.5). Ce `.dump` est sur le meme hote que la base. Il faut le
copier ensuite vers un support durable hors de GDServer, sinon un incident
sur l'hote emporterait la base et sa sauvegarde ensemble.

**Rappel du script lui-meme (deja verifie empiriquement en Phase 5)** : DOIT
etre execute avec un identifiant SUPERUTILISATEUR ou `BYPASSRLS` -
`edutrack_schema_owner` seul fait echouer tout le dump (`FORCE ROW LEVEL
SECURITY` s'applique a lui aussi). Conserver ce fichier `.dump` hors du depot,
sur un support durable distinct du conteneur de la base elle-meme (sinon la
sauvegarde disparait avec le probleme qu'elle etait censee couvrir).

Puisque la base applicative est **entierement vide** avant ce premier
chargement (aucune donnee n'y a jamais ete ecrite), cette sauvegarde capture
exactement l'etat "schema seul, zero ligne" - c'est le point de retour le
plus simple possible, et la preuve la plus simple a verifier (une
restauration doit reproduire une base vide, pas un etat partiel).

### 3.2 Retour arriere si le chargement produit un resultat aberrant

**Deux options, pas une seule** - le choix depend de ce qui s'est passe entre
la sauvegarde et le constat du probleme :

**Option A - retrait cible, si rien d'autre n'a ecrit dans la base depuis**
(le cas normal pour ce premier chargement, ou rien d'autre ne tourne encore) :
le chargement est scope par `school_year` et tracable par `loaded_in_run_id`
(voir section 4) - un retrait cible est possible et rapide :

```sql
-- Identifier le run a annuler
SELECT id, scope, started_at, finished_at, status, rows_loaded
FROM etl_load_runs ORDER BY started_at DESC LIMIT 5;

-- Retirer tout ce que CE run a ecrit (notes et moyennes des deux natures)
DELETE FROM grades WHERE loaded_in_run_id = '<run_id>';
DELETE FROM student_averages WHERE loaded_in_run_id = '<run_id>';
DELETE FROM load_quarantine WHERE run_id = '<run_id>';
DELETE FROM etl_load_runs WHERE id = '<run_id>';
```

**Retrait cible PAR UNITE** (exigence du directeur de projet, 27/11/2026) :
le run qui charge les 12 autres unites (etape 13 du recapitulatif) en
charge PLUSIEURS a la fois - annuler ce run entier pour un probleme
isole a une seule unite emporterait aussi les 11 autres. Le meme
retrait, filtre en plus par `unit_id`, annule UNE SEULE unite sans
toucher aux autres chargees dans le meme run :

```sql
DELETE FROM grades
  WHERE loaded_in_run_id = '<run_id>'
    AND unit_id = (SELECT id FROM units WHERE code = '<code_unite_applicative, ex. LAAYOUNE-PRIMAIRE>');
DELETE FROM student_averages
  WHERE loaded_in_run_id = '<run_id>'
    AND unit_id = (SELECT id FROM units WHERE code = '<code_unite_applicative>');
DELETE FROM load_quarantine
  WHERE run_id = '<run_id>'
    AND source_unit_code = (SELECT source_unit_code FROM source_unit_mappings
                             WHERE unit_id = (SELECT id FROM units WHERE code = '<code_unite_applicative>'));
-- etl_load_runs n'est PAS supprime ici (le run couvre plusieurs unites,
-- dont certaines restent valides) - seulement si TOUTES les unites du
-- run sont retirees une a une.
```

A executer avec un role `BYPASSRLS` (superutilisateur ou `etl_loader_owner`),
sinon `FORCE ROW LEVEL SECURITY` bloque silencieusement une partie du retrait
selon les unites.

**Ou executer ce SQL (01/12/2026)** : dans le client SQL generique de la
section 1.5, sur `edutrack_app_net`, jamais depuis l'hote.

**Option B - restauration complete depuis la sauvegarde**, si le doute porte
sur l'integrite plus large de la base (pas seulement ce run), ou si autre
chose a deja ecrit dans la base entre la sauvegarde et le constat :

```sh
# Base cible VIDE et deja creee, roles de cluster deja bootstrap - voir
# infra/restore-database.sh (procedure obligatoire, deja verifiee en Phase 5).
# Meme commande que le script (pg_restore --dbname), executee dans un
# conteneur sur edutrack_app_net (section 1.5), URL jamais en argument.
read -rs DB_URL && export DB_URL            # URL de la base CIBLE - confirmation explicite separee
docker run --rm --network edutrack_app_net -e DB_URL -e SAUV_FICHIER \
  -v "$SAUV_DIR:/sauvegardes:ro" "$PG_IMAGE" \
  sh -c 'pg_restore --dbname="$DB_URL" "/sauvegardes/$SAUV_FICHIER"'
unset DB_URL
```

**Decide (directeur de projet, 27/11/2026)** : option A (retrait cible)
pour ce premier chargement, puisque la base est neuve et que rien
d'autre n'y ecrit encore. Garder l'option B comme filet de securite si le constat
intervient plus tard, une fois que d'autres ecritures (comptes utilisateurs,
grants) auront eu lieu entre-temps.

---

## 4. Le chargement lui-meme

### 4.1 Prealable obligatoire, jamais fait - les referentiels sont VIDES

**Point verifie par lecture directe des migrations** : `units`, `levels`,
`subjects`, `periods` et `source_unit_mappings` n'ont jamais ete peuples
d'aucune donnee reelle, dans aucun environnement (migration
`20261123000001_referentials.cjs`, commentaire explicite ; migration
`20261126000014`, commentaire explicite : "Tables actuellement VIDES dans
tout environnement"). **Charger une annee scolaire sans avoir prealablement
cree les lignes `units`/`levels`/`subjects`/`periods` reelles ET rempli
`source_unit_mappings` ne produira RIEN d'utile** - chaque ligne source sans
unite mappable part en quarantaine (`load_quarantine`), chaque ligne avec un
niveau/matiere/periode inconnu leve une exception bruyante (le job s'arrete,
rien n'est ecrit - transaction annulee).

**Correction factuelle (27/11/2026)** : le reseau compte **13 unites
ecole-cycle**, pas 18 - Benguerir, Safi et Youssoufia avec primaire,
college et lycee ; Khouribga avec college et lycee ; El Jadida et
Laayoune avec le primaire seul. Report partout ou "18 ecoles" avait ete
ecrit a tort (README, notes de Phase 2/3, dossier de relecture
independante Phase 6, ADR 0003).

**Exigence du directeur de projet : ces codes doivent venir du catalogue
reel de la source, jamais d'une saisie a la main.** Methode - les cinq
requetes ci-dessous s'executent **en lecture seule, connecte comme
`etl_source_reader_role`**, le role de jour 2, deja accorde exactement
sur les colonnes necessaires (`dim_etablissement`, `dim_niveau`,
`dim_matieres`, `dim_evaluations`, verifie par relecture directe de
`003-grants.sql`, points 9 et suivants - aucun nouvel acces a demander).
Chaque `INSERT` ci-apres se construit a partir du RESULTAT de ces
requetes, pas d'une valeur tapee a la main.

**a) Les unites reelles (devrait renvoyer exactement 13 lignes)** :

```sql
SELECT code_etablissement, nom_etablissement, ville, cycle
FROM dim_etablissement
ORDER BY ville, cycle;
```

Si ce nombre n'est PAS 13, c'est un ecart reel avec l'attendu du directeur
de projet a eclaircir avant de continuer - pas a ignorer.

**b) Verification de correspondance - le pont `dim_classes.etablissement` <-> `dim_etablissement.code_etablissement`.**
`dim_classes.etablissement` est un texte libre (`character varying`), pas
une cle etrangere declaree vers `dim_etablissement` dans le catalogue -
la correspondance doit donc etre VERIFIEE, jamais supposee identique par
construction :

```sql
-- Valeurs distinctes reellement utilisees dans dim_classes pour l'annee visee
SELECT DISTINCT etablissement FROM dim_classes
WHERE annee_scolaire = '2025-2026'
ORDER BY etablissement;
```

**Mesure reelle (directeur de projet, 27/11/2026, lecture seule en
production) : AUCUNE des 13 valeurs ne correspond exactement entre
`dim_classes.etablissement` et `dim_etablissement.code_etablissement`.**
L'ecart est systematique, trois differences constantes sur les treize :

1. Accent sur `ECOLE` - absent dans `dim_classes`, present
   (`ÉCOLE`) dans `dim_etablissement`.
2. Separateur apres `ECOLE`/`ÉCOLE` - soulignage (`_`) dans
   `dim_classes`, espace dans `dim_etablissement`.
3. Accent sur `LYCEE` - absent dans `dim_classes`, present
   (`LYCÉE`) dans `dim_etablissement`, pour les unites college/lycee.

Exemple confirme : `dim_classes` = `ECOLE_BENGUERIR_COLLEGE`,
`dim_etablissement.code_etablissement` = `ÉCOLE BENGUERIR_COLLEGE`.
**Une correspondance stricte (`=`) aurait envoye la TOTALITE des lignes
en quarantaine, sans erreur bruyante** - exactement le risque silencieux
que ce dossier existe pour prevenir.

**Decision du directeur de projet** : l'ecart est absorbe par
`source_unit_mappings`, PAS par une modification de la base source (hors
de portee et hors d'autorite de ce dossier) ni par une normalisation
automatique (suppression d'accents, remplacement de separateurs) dans le
code ou la requete - "une correspondance explicite et verifiable vaut
mieux qu'une regle qui marcherait par accident". Les 13 correspondances
sont saisies **une par une**, valeur exacte de `dim_classes` d'un cote,
unite applicative de l'autre.

**Tableau de correspondance - les 13 paires, mesurees reellement en
production (directeur de projet, lecture seule, 27/11/2026).** Zero
valeur deduite du motif a 3 differences - chacune vient de la mesure.
**Verification de couverture faite par le directeur de projet en
mesurant** : les 13 unites du referentiel sont presentes et couvrent
exactement les six villes attendues, aucune unite orpheline d'un cote
ou de l'autre.

La troisieme colonne est le nombre de LIGNES dans `dim_classes` pour
cette unite (annee scolaire mesuree) - **une inscription, pas un
effectif d'eleves distincts** (une meme eleve peut, en principe,
correspondre a plusieurs lignes - changement de classe en cours
d'annee, etc. ; cette colonne ne doit jamais etre lue comme "nombre
d'eleves" sans verification supplementaire). Sert de point de
comparaison brut pour la verification 4.5.e, pas de recensement
d'effectifs.

| `dim_classes.etablissement` (exact) | `dim_etablissement.code_etablissement` (exact) | Lignes `dim_classes` | Code unite applicative |
|---|---|---|---|
| `ECOLE_BENGUERIR_COLLEGE` | `ÉCOLE BENGUERIR_COLLEGE` | 1841 | `BENGUERIR-COLLEGE` |
| `ECOLE_BENGUERIR_LYCEE` | `ÉCOLE BENGUERIR_LYCÉE` | 926 | `BENGUERIR-LYCEE` |
| `ECOLE_BENGUERIR_PRIMAIRE` | `ÉCOLE BENGUERIR_PRIMAIRE` | 4065 | `BENGUERIR-PRIMAIRE` |
| `ECOLE_ELJADIDA_PRIMAIRE` | `ÉCOLE ELJADIDA_PRIMAIRE` | 10063 | `EL_JADIDA-PRIMAIRE` |
| `ECOLE_KHOURIBGA_COLLEGE` | `ÉCOLE KHOURIBGA_COLLEGE` | 6813 | `KHOURIBGA-COLLEGE` |
| `ECOLE_KHOURIBGA_LYCEE` | `ÉCOLE KHOURIBGA_LYCÉE` | 2705 | `KHOURIBGA-LYCEE` |
| `ECOLE_LAAYOUNE_PRIMAIRE` | `ÉCOLE LAAYOUNE_PRIMAIRE` | 6644 | `LAAYOUNE-PRIMAIRE` |
| `ECOLE_SAFI_COLLEGE` | `ÉCOLE SAFI_COLLEGE` | 2353 | `SAFI-COLLEGE` |
| `ECOLE_SAFI_LYCEE` | `ÉCOLE SAFI_LYCÉE` | 1814 | `SAFI-LYCEE` |
| `ECOLE_SAFI_PRIMAIRE` | `ÉCOLE SAFI_PRIMAIRE` | 8391 | `SAFI-PRIMAIRE` |
| `ECOLE_YOUSSOUFIA_COLLEGE` | `ÉCOLE YOUSSOUFIA_COLLEGE` | 3626 | `YOUSSOUFIA-COLLEGE` |
| `ECOLE_YOUSSOUFIA_LYCEE` | `ÉCOLE YOUSSOUFIA_LYCÉE` | 1280 | `YOUSSOUFIA-LYCEE` |
| `ECOLE_YOUSSOUFIA_PRIMAIRE` | `ÉCOLE YOUSSOUFIA_PRIMAIRE` | 7883 | `YOUSSOUFIA-PRIMAIRE` |

Note orthographique mesuree, a reporter telle quelle : `ELJADIDA` est
accole (sans soulignage ni espace interne) dans les deux colonnes
source, a la difference des autres villes - a ne pas "corriger" en
`EL_JADIDA` ou `EL JADIDA` dans les valeurs saisies en colonnes 1/2 (le
code unite applicative, colonne 4, reste un choix de cette session,
donc peut garder `EL_JADIDA-PRIMAIRE` sans que cela contredise la
valeur source).

Code unite applicative (colonne 4) : proposition de cette session, pas
une mesure - a ajuster librement avant la saisie, elle ne sort de rien
du catalogue source.

**Unite pilote : DECIDEE (directeur de projet, 27/11/2026) - Laayoune.**
`dim_classes.etablissement` = `ECOLE_LAAYOUNE_PRIMAIRE`,
`dim_etablissement.code_etablissement` = `ÉCOLE LAAYOUNE_PRIMAIRE`, 6644
lignes dans `dim_classes` (voir le tableau des 13 ci-dessus). Choisie
pour son volume - le plus petit des deux unites primaires a cycle
unique (El Jadida et Laayoune), donc le plus facile a verifier chiffre
par chiffre pour ce premier chargement reel.

**Precision du directeur de projet, a noter explicitement : le pilote
porte sur ce PREMIER CHARGEMENT, pas sur le perimetre du projet.** Les
treize unites seront chargees - Laayoune d'abord, pour verifier les
chiffres sur un volume maitrisable, les douze autres ensuite avec la
MEME commande (section 4.4) une fois la verification de Laayoune faite
(section 4.5, criteres de la section 5 tous francs). "Pilote" ne
signifie donc pas "peut-etre les autres, peut-etre pas" - c'est l'ordre
d'execution, pas une reduction de perimetre.

Code unite applicative retenu pour Laayoune (colonne 4 du tableau
ci-dessus) : `LAAYOUNE-PRIMAIRE`.

**Nouveau controle demande - echoue si une valeur de `dim_classes` n'a
aucune correspondance declaree.** Deux bases distinctes (source et
applicative), donc deux requetes, jamais une jointure directe entre les
deux (pas de `dblink`/FDW - voir le signalement du 27/11/2026 sur
`dblink_connect_u`, hors de portee pour ce role de toute maniere) :

```sql
-- 1. Sur la SOURCE (etl_source_reader_role) - obtenir la liste exacte
SELECT DISTINCT etablissement FROM dim_classes
WHERE annee_scolaire = '2025-2026'
ORDER BY etablissement;

-- 2. Sur la base APPLICATIVE - comparer au resultat mesure (13 valeurs,
--    voir le tableau de correspondance ci-dessous). Zero ligne attendue.
WITH valeurs_source(valeur) AS (
  VALUES
    ('ECOLE_BENGUERIR_COLLEGE'), ('ECOLE_BENGUERIR_LYCEE'), ('ECOLE_BENGUERIR_PRIMAIRE'),
    ('ECOLE_ELJADIDA_PRIMAIRE'), ('ECOLE_KHOURIBGA_COLLEGE'), ('ECOLE_KHOURIBGA_LYCEE'),
    ('ECOLE_LAAYOUNE_PRIMAIRE'), ('ECOLE_SAFI_COLLEGE'), ('ECOLE_SAFI_LYCEE'),
    ('ECOLE_SAFI_PRIMAIRE'), ('ECOLE_YOUSSOUFIA_COLLEGE'), ('ECOLE_YOUSSOUFIA_LYCEE'),
    ('ECOLE_YOUSSOUFIA_PRIMAIRE')
    -- Si une execution future de la requete 1 renvoie une 14e valeur
    -- (nouvelle unite reelle), l'ajouter ici d'abord par mesure, jamais
    -- par deduction.
)
SELECT valeur AS "non mappee - echec"
FROM valeurs_source
WHERE valeur NOT IN (SELECT source_unit_code FROM source_unit_mappings);
```

**Toute ligne renvoyee par cette deuxieme requete est un echec de ce
controle** - une valeur reelle de `dim_classes.etablissement` sans
correspondance declaree dans `source_unit_mappings`, qui partirait en
quarantaine silencieusement au chargement. A executer **avant** le
chargement (sur le perimetre complet des 13, meme si seule l'unite
pilote est chargee cette fois - pour confirmer que les 12 autres sont
bien identifiees comme "non mappees encore", pas "oubliees sans le
savoir") et **apres**, comme verification finale.

**c) Niveaux reellement utilises, pour le cycle de l'unite pilote
(Laayoune, primaire)** (le libelle exact du cycle "primaire" dans
`dim_etablissement.cycle` doit d'abord etre lu pour la ligne Laayoune,
pas suppose - le tableau de correspondance ci-dessus donne le
`code_etablissement`, pas la valeur de la colonne `cycle` elle-meme) :

```sql
-- D'abord, lire le libelle exact du cycle pour Laayoune :
SELECT cycle FROM dim_etablissement WHERE code_etablissement = 'ÉCOLE LAAYOUNE_PRIMAIRE';

-- Puis, avec ce libelle exact :
SELECT niveau, cycle, ordre_niveau FROM dim_niveau
WHERE cycle = '<libelle exact obtenu ci-dessus>'
ORDER BY ordre_niveau;
```

**d) Matieres reellement utilisees par l'unite pilote (Laayoune) pour
l'annee chargee** (pas le catalogue global `dim_matieres` - seulement ce
qui est reellement note pour CETTE unite, pour eviter de peupler des
matieres jamais utilisees ici) :

```sql
SELECT DISTINCT m.code_matiere, m.nom_matiere
FROM notes_matieres n
JOIN dim_matieres m ON m.code_matiere = n.code_matiere
WHERE n.etablissement = 'ECOLE_LAAYOUNE_PRIMAIRE'
  AND n.annee_scolaire = '2025-2026'
ORDER BY m.code_matiere;
```

**e) Periodes reellement utilisees par l'unite pilote (Laayoune) pour
l'annee chargee** (meme logique : ce qui est reellement note, pas le
catalogue global des evaluations) :

```sql
SELECT DISTINCT n.code_periode
FROM notes_matieres n
WHERE n.etablissement = 'ECOLE_LAAYOUNE_PRIMAIRE'
  AND n.annee_scolaire = '2025-2026'
ORDER BY n.code_periode;

-- Puis, pour nommer chaque periode trouvee :
SELECT code_evaluation, libelle_evaluation, semestre, libelle_semestre
FROM dim_evaluations
WHERE code_evaluation IN (/* la liste obtenue ci-dessus */)
ORDER BY ordre_eval;
```

Une fois ces cinq resultats obtenus **par lecture reelle de la source**,
les `INSERT` suivants transcrivent directement ces resultats - zero
valeur inventee :

```sql
-- units/levels/subjects/periods : SEULEMENT Laayoune pour ce premier
-- chargement (section 4.2) - les 12 autres suivront, meme methode,
-- une fois ce chargement confirme bon.
INSERT INTO units (code, name) VALUES ('LAAYOUNE-PRIMAIRE', 'École Laâyoune - Primaire');

INSERT INTO levels (code, name) VALUES ('<niveau, resultat c>', '<niveau, resultat c>');  -- une ligne par niveau trouve au point c

INSERT INTO subjects (code, name) VALUES ('<code_matiere, resultat d>', '<nom_matiere, resultat d>');  -- une ligne par matiere trouvee au point d

INSERT INTO periods (unit_id, code, label)
  VALUES ((SELECT id FROM units WHERE code = 'LAAYOUNE-PRIMAIRE'), '<code_evaluation, resultat e>', '<libelle_evaluation, resultat e>');  -- une ligne par periode trouvee au point e
```

**`source_unit_mappings` : les TREIZE correspondances, saisies
maintenant** (decision du directeur de projet, 27/11/2026) - independant
de combien d'unites sont effectivement chargees ce tour-ci. Une
correspondance declaree ne charge rien a elle seule (il faut aussi
`units`/`levels`/`subjects`/`periods` pour cette unite) ; elle sert
uniquement a ce que le controle de la page precedente ("echoue si une
valeur de `dim_classes` n'a aucune correspondance declaree") passe pour
les 13, pas seulement pour le pilote :

```sql
-- Les 13 unites, codes de la colonne 4 du tableau mesure ci-dessus.
-- Prealable : creer les 13 lignes `units` (code, name) avant ce bloc -
-- sans encore peupler leurs niveaux/matieres/periodes pour les 12
-- non pilotes, ce qui attend leur propre chargement (section 4.2).
INSERT INTO source_unit_mappings (source_unit_code, unit_id) VALUES
  ('ECOLE_BENGUERIR_COLLEGE', (SELECT id FROM units WHERE code = 'BENGUERIR-COLLEGE')),
  ('ECOLE_BENGUERIR_LYCEE', (SELECT id FROM units WHERE code = 'BENGUERIR-LYCEE')),
  ('ECOLE_BENGUERIR_PRIMAIRE', (SELECT id FROM units WHERE code = 'BENGUERIR-PRIMAIRE')),
  ('ECOLE_ELJADIDA_PRIMAIRE', (SELECT id FROM units WHERE code = 'EL_JADIDA-PRIMAIRE')),
  ('ECOLE_KHOURIBGA_COLLEGE', (SELECT id FROM units WHERE code = 'KHOURIBGA-COLLEGE')),
  ('ECOLE_KHOURIBGA_LYCEE', (SELECT id FROM units WHERE code = 'KHOURIBGA-LYCEE')),
  ('ECOLE_LAAYOUNE_PRIMAIRE', (SELECT id FROM units WHERE code = 'LAAYOUNE-PRIMAIRE')),
  ('ECOLE_SAFI_COLLEGE', (SELECT id FROM units WHERE code = 'SAFI-COLLEGE')),
  ('ECOLE_SAFI_LYCEE', (SELECT id FROM units WHERE code = 'SAFI-LYCEE')),
  ('ECOLE_SAFI_PRIMAIRE', (SELECT id FROM units WHERE code = 'SAFI-PRIMAIRE')),
  ('ECOLE_YOUSSOUFIA_COLLEGE', (SELECT id FROM units WHERE code = 'YOUSSOUFIA-COLLEGE')),
  ('ECOLE_YOUSSOUFIA_LYCEE', (SELECT id FROM units WHERE code = 'YOUSSOUFIA-LYCEE')),
  ('ECOLE_YOUSSOUFIA_PRIMAIRE', (SELECT id FROM units WHERE code = 'YOUSSOUFIA-PRIMAIRE'));
```

A executer avec un role ayant `INSERT` sur ces tables (`edutrack_schema_owner`
ou superutilisateur - ces 5 tables n'ont pas de RLS, "referentiels globaux,
non sensibles", migration 1 et commentaire de migration 15).

### 4.2 Etablissement pilote - DECIDE : Laayoune

**Decision du directeur de projet (27/11/2026) : Laayoune**
(`ECOLE_LAAYOUNE_PRIMAIRE` / `ÉCOLE LAAYOUNE_PRIMAIRE`, code unite
applicative `LAAYOUNE-PRIMAIRE`, 6644 lignes dans `dim_classes`). Une
unite PRIMAIRE - seul cycle ou les composantes de matieres existent et
ou le depistage actuel fonctionne - et, parmi les deux unites primaires
a cycle unique (El Jadida et Laayoune), la plus petite en volume : la
plus facile a verifier chiffre par chiffre pour ce premier chargement.

**Le pilote porte sur l'ORDRE D'EXECUTION de ce premier chargement, pas
sur le perimetre du projet** (precision explicite du directeur de
projet) : les 13 unites seront toutes chargees. Laayoune d'abord, pour
verifier les chiffres sur un volume maitrisable ; les 12 autres ensuite,
avec la MEME commande (section 4.4), une fois la verification de
Laayoune faite (section 4.5) et aucun critere de la section 5 rencontre.

### 4.3 Annee scolaire - DECIDEE

**2025-2026** (decision du directeur de projet, 27/11/2026) : annee
complete dans la source, permettant une comparaison chiffree avec la
base d'origine (voir la verification (e) de la section 4.5, ajoutee a sa
demande). L'annee en cours, 2026-2027, n'a que les premieres evaluations
et ne permettrait pas cette comparaison.

### 4.3bis RESOLU - filtre d'unite implemente (option A)

**Trouve en verifiant le plan pilote contre le code reel, pas suppose.**
`readSourceGrades`/`readSourceAverages` (`src/etl/source.ts`) ne filtrent
QUE par `annee_scolaire` - aucun parametre d'unite. Lancer
`node dist/etl/cli.js "2025-2026"` lirait et tenterait de charger les
notes des **13 unites**, pas seulement Laayoune.

`load_grade`/`load_student_average` (migration
`20261126000015_etl_loader_owner_and_load_functions.cjs`) resolvent la
PERIODE par `WHERE unit_id = v_unit_id AND code = p_period_code` - un
niveau/matiere/periode inconnu leve `RAISE EXCEPTION`, pas une
quarantaine (decision deliberee : "referentiels petits et controles,
une absence est un probleme de configuration"). Puisque seule Laayoune
aura des lignes `periods`, **la premiere ligne source appartenant a une
des 12 autres unites (dont le mapping existe desormais, voir section
4.1) leve une exception et annule TOUTE la transaction - y compris les
lignes de Laayoune deja traitees.** Le job est atomique par construction
(une seule transaction, verifie par `tests/deny/etl-job-atomicity.test.js`) -
cette meme garantie qui protege contre un etat mixte rend aussi
impossible un chargement partiel involontaire : soit tout, soit rien.

**Le plan "Laayoune d'abord" tel que decide ne peut donc pas s'executer
avec la commande actuelle.** Deux options, ni l'une ni l'autre deja
faite :

**Option A choisie et realisee (27/11/2026)** : `readSourceGrades`/
`readSourceAverages` (`src/etl/source.ts`) acceptent desormais un
troisieme parametre optionnel `sourceUnitCode` qui filtre la lecture
ELLE-MEME (`AND etablissement = $2` / `AND dc.etablissement = $2`),
jamais un filtrage apres coup - aucune ligne d'une autre unite ne
transite jamais en memoire. Omis (ou `undefined`), le comportement est
inchange - retro-compatible, confirme par les tests existants (152/152
toujours verts). Repercute au CLI (`src/etl/cli.ts`) comme troisieme
argument optionnel.

**Verifie par un nouveau test, dans les deux sens**
(`tests/deny/etl-job-source-unit-filter.test.js`) : une deuxieme unite
fictive ajoutee au gabarit de source persistant, puis confirme que
filtrer sur une unite ne fait disparaitre aucune de ses propres lignes
ET ne fait apparaitre aucune ligne de l'autre - pour `notes_matieres`
(role reel `etl_source_reader_role`) et pour les moyennes (limite deja
documentee : `dim_classes` n'a aucune policy RLS pour ce role, verifie
donc via le superutilisateur source, pas via le role reel - meme
limite que `etl-job-source-read.test.js`).

**Option B (peupler aussi les 12 autres unites avant ce premier run,
chargeant les 13 d'un coup) reste ecartee** - elle contredisait le plan
"Laayoune d'abord" tel que decide ; l'option A le respecte
litteralement.

### 4.4 Commande du chargement

**Revise (01/12/2026)** : la base applicative et le store sont sur des
reseaux internes. Le job s'execute donc dans un conteneur
`edutrack-etl:$SHA` (section 1.5). Ce conteneur est cree sur son reseau
permanent `edutrack_etl_net`, attache a `edutrack_app_net` et
`edutrack_store_net` **pour la duree du run seulement**, puis detache et
supprime, conformement a la topologie. Il ne s'execute jamais depuis
l'hote. **Prepare, non execute.**

[GDServer], depuis `~/edutrack360-build`, avec `SHA` defini (section 1.5) :

```sh
# 0. Prealables : sauvegarde faite (section 3.1) ; aucun conteneur ETL sur
#    les reseaux de la base et du store (etat "hors run", test 6).
docker network inspect -f '{{.Name}}: {{range .Containers}}{{.Name}} {{end}}' edutrack_app_net edutrack_store_net

# 1. Secrets, saisie masquee (jamais en argument, jamais dans un fichier).
#    Hote de PSEUDONYM_MAPPING_STORE_URL = nom du conteneur store ;
#    hote de ETL_LOADER_DATABASE_URL = nom du conteneur de la base applicative ;
#    hote de ETL_SOURCE_READER_DATABASE_URL = celui verifie par T-etl-source.
read -rs ETL_SOURCE_READER_DATABASE_URL && export ETL_SOURCE_READER_DATABASE_URL
read -rs PSEUDONYM_MAPPING_STORE_URL    && export PSEUDONYM_MAPPING_STORE_URL
read -rs ETL_LOADER_DATABASE_URL        && export ETL_LOADER_DATABASE_URL

# 2. Creation sur le reseau permanent de l'ETL. Arguments : annee scolaire,
#    puis filtre d'unite OBLIGATOIRE pour ce premier run (section 4.3bis) -
#    sans lui, les 13 unites sont lues, pas seulement Laayoune.
RUN_NAME="edutrack-etl-run-$(date +%Y%m%d-%H%M)"
docker create --name "$RUN_NAME" --network edutrack_etl_net \
  -e ETL_SOURCE_READER_DATABASE_URL -e PSEUDONYM_MAPPING_STORE_URL -e ETL_LOADER_DATABASE_URL \
  "edutrack-etl:$SHA" "2025-2026" "ECOLE_LAAYOUNE_PRIMAIRE"
unset ETL_SOURCE_READER_DATABASE_URL PSEUDONYM_MAPPING_STORE_URL ETL_LOADER_DATABASE_URL

# 3. Attachement pour la duree du run. Attendu : exactement les trois reseaux.
docker network connect edutrack_app_net   "$RUN_NAME"
docker network connect edutrack_store_net "$RUN_NAME"
docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$RUN_NAME"

# 4. Execution. Les journaux s'affichent jusqu'a la fin du job ; Ctrl-C
#    n'interrompt que l'affichage, pas le job.
docker start "$RUN_NAME" >/dev/null
docker logs -f "$RUN_NAME"
CODE=$(docker wait "$RUN_NAME"); echo "[$RUN_NAME] code=$CODE"

# 5. Fin du run, QUEL QUE SOIT le code : detachement puis suppression.
#    La suppression efface aussi les trois secrets de la configuration du
#    conteneur.
docker network disconnect edutrack_app_net   "$RUN_NAME"
docker network disconnect edutrack_store_net "$RUN_NAME"
docker rm "$RUN_NAME"

# 6. Retour a l'etat "hors run" (test 6). Attendu : aucun conteneur ETL listé.
docker network inspect -f '{{.Name}}: {{range .Containers}}{{.Name}} {{end}}' edutrack_app_net edutrack_store_net
```

Une fois Laayoune verifiee bonne (section 4.5), on recommence les etapes 0
a 6 avec, a l'etape 2, **seulement** l'annee scolaire (`"2025-2026"`, sans
troisieme argument). Ce run charge les 12 autres unites : leurs
referentiels et correspondances sont deja en place depuis la section 4.1.

**Hors de cette section, a traiter plus tard** : les runs recurrents
(tache planifiee Coolify) devront reproduire le meme cycle attacher ->
executer -> detacher. Une tache Coolify qui laisserait l'ETL attache en
permanence a la base et au store contredirait la topologie. Le test 6 de
la batterie le detecterait.

Le job est atomique (une seule transaction du premier `BEGIN` au `COMMIT`
final, verifie par deux interruptions reelles en construisant la Phase 7 -
`tests/deny/etl-job-atomicity.test.js`) : soit tout le run commite, soit rien
ne persiste. Un `exitCode` different de 0 signale un run `failed` - dans ce
cas, rien n'a ete ecrit, aucun retour arriere n'est necessaire (voir section
5).

### 4.5 Ce qu'il faut verifier juste apres, avant de considerer le run bon

**Prealable, AVANT de lancer le chargement** : rejouer le controle de
couverture des correspondances (section 4.1 - "echoue si une valeur de
`dim_classes` n'a aucune correspondance declaree"). Zero ligne attendue
pour les 13 valeurs, pas seulement celle de l'unite pilote.

**a) Nombre de lignes par unite** :

```sql
SELECT u.code, u.name, count(*) AS nb_notes
FROM grades g
JOIN classes c ON c.id = g.class_id
JOIN units u ON u.id = c.unit_id
WHERE g.loaded_in_run_id = '<run_id>'
GROUP BY u.code, u.name
ORDER BY u.code;

SELECT u.code, u.name, sa.average_kind, count(*) AS nb_moyennes
FROM student_averages sa
JOIN classes c ON c.id = sa.class_id
JOIN units u ON u.id = c.unit_id
WHERE sa.loaded_in_run_id = '<run_id>'
GROUP BY u.code, u.name, sa.average_kind
ORDER BY u.code;
```

A comparer a une attente reelle (effectifs connus de l'etablissement/des
etablissements charges) - **cette session n'a aucune connaissance du nombre
reel d'eleves/notes attendu**, cette comparaison est necessairement la vôtre.

**b) Lignes en quarantaine** (fonction `list_quarantine`, deja construite et
testee - `tests/deny/load-quarantine.test.js`) :

```sql
SELECT * FROM list_quarantine('<run_id>');
```

**Toute ligne en quarantaine sur ce premier chargement signale presque
certainement un etablissement/code source non encore mappe dans
`source_unit_mappings`** (section 4.1) - pas une donnee reellement
indesirable. Un grand nombre de lignes en quarantaine est un signal de
mapping incomplet, a corriger (section 4.1) avant de recharger, plutot qu'a
ignorer.

**c) Date de fraicheur** :

```sql
SELECT * FROM v_latest_successful_etl_run;
```

Doit montrer un run avec `status = 'success'` et un `finished_at` recent -
rappel verifie par execution (`tests/deny/etl-job-freshness.test.js`) : un
run echoue a un `finished_at` PLUS RECENT que le dernier succes, mais cette
vue le filtre deja (`WHERE status = 'success'`) - ne jamais la remplacer par
un `MAX(finished_at)` nu pour cette verification.

**d) Absence de tout `code_massar` dans la base applicative** - LA
verification non negociable. Methode identique au balayage de sentinelle deja
construit et verifie (`tests/deny/sentinel-code-massar-sweep.test.js`),
adaptee a la vraie donnee plutot qu'a une sentinelle de test :

```sql
-- Decouverte depuis le catalogue (pas une liste de colonnes ecrite a la
-- main - couvre automatiquement toute table/colonne texte presente).
SELECT c.table_name, c.column_name
FROM information_schema.columns c
JOIN information_schema.tables t
  ON t.table_schema = c.table_schema AND t.table_name = c.table_name
WHERE c.table_schema = 'public'
  AND t.table_type = 'BASE TABLE'
  AND c.data_type IN ('text', 'character varying', 'character');
```

Puis, pour chaque `(table_name, column_name)` retourne, chercher un motif
correspondant au format reel d'un code MASSAR (le directeur de projet connait
ce format exact - cette session ne l'affirme pas) :

```sql
SELECT count(*) FROM <table_name> WHERE <column_name> ~ '<motif-massar-reel>';
```

**Zero occurrence attendue, dans TOUTES les colonnes, sans exception.** Une
seule ligne trouvee est un incident de confidentialite reel, pas une
verification secondaire - voir le critere d'annulation correspondant,
section 5.

**e) Comparaison du nombre de notes charge au nombre de notes de la
source, pour Laayoune** (controle ajoute a la demande explicite du
directeur de projet, 27/11/2026 : "un ecart silencieux est le defaut le
plus probable d'un premier chargement") :

```sql
-- Sur la SOURCE, connecte comme etl_source_reader_role :
SELECT count(*) FROM notes_matieres
WHERE etablissement = 'ECOLE_LAAYOUNE_PRIMAIRE'
  AND annee_scolaire = '2025-2026';

-- Sur la base APPLICATIVE, apres le run, connecte comme etl_loader_role
-- ou superutilisateur - u.code est le code UNITE APPLICATIVE
-- (LAAYOUNE-PRIMAIRE), PAS le code source (ECOLE_LAAYOUNE_PRIMAIRE) :
SELECT count(*) FROM grades g
JOIN classes c ON c.id = g.class_id
JOIN units u ON u.id = c.unit_id
WHERE u.code = 'LAAYOUNE-PRIMAIRE'
  AND g.school_year = '2025-2026';
```

**Ces deux chiffres doivent etre EXACTEMENT egaux, pas seulement
proches** - raisonnement par construction : pour Laayoune
specifiquement, le mapping (`source_unit_mappings`) vient d'etre pose
(section 4.1), donc aucune ligne de CETTE unite ne devrait partir en
quarantaine pour cause d'unite non mappable ; et un niveau/matiere/
periode inconnu aurait leve une exception qui aurait annule tout le run
(rien ne serait charge du tout, pas une perte partielle silencieuse). Un
ecart entre les deux chiffres, sur un run `status = 'success'`, signale
donc un angle mort reel de ce raisonnement (par exemple : des lignes de
notes PORTANT sur un `code_massar` ne resolvant jamais vers un
`student_code`, ou une condition du `WHERE` de `readSourceGrades` qui
exclut silencieusement des lignes que ce comptage source n'exclut pas) -
a comprendre avant de garder le run, pas a mettre sur le compte d'un
arrondi.

---

## 5. Criteres qui feraient annuler le chargement plutot que le garder

Par ordre de gravite :

1. **Tout `code_massar` trouve dans la base applicative** (verification 4.5.d)
   - annulation IMMEDIATE, sans discussion, quelle que soit la quantite
   (meme une seule occurrence). Retour arriere (section 3.2, option A ou B
   selon ce qui a ecrit depuis) puis investigation avant toute nouvelle
   tentative - c'est l'invariant que ce dossier ne peut pas se permettre de
   violer, meme une fois.
2. **Le controle de couverture des correspondances (section 4.1) trouve
   une valeur `dim_classes.etablissement` sans ligne dans
   `source_unit_mappings`, EXECUTE AVANT le chargement** - ne pas
   lancer le chargement avant que ce controle renvoie zero ligne. C'est
   exactement le defaut mesure le 27/11/2026 (correspondance textuelle
   stricte qui aurait envoye la totalite des lignes en quarantaine sans
   erreur visible) ; ce controle existe precisement pour ne jamais le
   revivre silencieusement.
3. **Ecart entre le nombre de notes charge et le nombre de notes de la
   source pour l'unite pilote** (verification 4.5.e, ajoutee a la
   demande explicite du directeur de projet - "un ecart silencieux est
   le defaut le plus probable d'un premier chargement") - meme un run
   `status = 'success'` ne garantit pas, a lui seul, que chaque ligne
   source a reellement ete comptee ; ne pas garder le run avant d'avoir
   explique l'ecart (voir le raisonnement complet en 4.5.e).
4. **`status != 'success'` sur le run** (echec rattrape ou connexion perdue) -
   par construction, rien n'est ecrit dans ce cas (transaction atomique) :
   aucun retour arriere technique n'est necessaire, mais le run ne doit pas
   etre retente avant d'avoir compris la cause reelle de l'echec dans les
   journaux du job.
5. **Proportion de lignes en quarantaine anormalement elevee** (au-dela de ce
   qu'un mapping encore incomplet expliquerait raisonnablement) - signale un
   probleme de `source_unit_mappings`/referentiels (section 4.1), pas une
   donnee source reellement a exclure. Ne pas garder tel quel : completer le
   mapping, recharger (le rechargement complet est idempotent - verifie,
   `tests/deny/etl-job-average-idempotency.test.js`), puis reverifier.
6. **Nombre de lignes par unite manifestement incoherent** avec une
   connaissance reelle des effectifs (verification 4.5.a) - en trop ou en
   trop peu. Cette session ne peut pas juger ce point elle-meme (aucune
   connaissance des effectifs reels) ; si le directeur de projet juge le
   chiffre aberrant, ne pas garder le run avant d'avoir compris pourquoi
   (mapping, filtre source, ou probleme reel cote source).
7. **`v_latest_successful_etl_run` ne reflete pas ce qui vient d'etre
   charge** (verification 4.5.c) - signe que quelque chose s'est passe
   differemment de ce que les journaux du job rapportent ; ne pas faire
   confiance a la fraicheur affichee avant d'avoir compris l'ecart.

**Ce qui NE justifie PAS une annulation** : quelques lignes isolees en
quarantaine une fois le mapping complete (comportement attendu et deja
verifie - une ligne sans unite mappable part en quarantaine plutot que
d'echouer ou d'etre perdue silencieusement, c'est la garantie construite en
Phase 7) ; un `exitCode` a 0 avec un `rows_loaded` inferieur a l'annee
precedente si la cause reelle (moins d'eleves, moins d'evaluations saisies a
cette date) est connue et explicable.

---

## Recapitulatif - ordre d'execution

1. Creer les quatre reseaux Docker sur GDServer (section 2.1) :
   `edutrack_portail_net`, `edutrack_app_net` (interne), `edutrack_etl_net`,
   `edutrack_store_net` (interne).
2. Executer la **phase A** de la batterie de 8 tests (11 executions, cibles
   doublures), archiver le resultat (section 2.2) - **avant** de deployer
   quoi que ce soit dessus.
3. Deployer la base applicative sur `reseau-base-applicative` (section 1.1),
   `infra/bootstrap-roles.sql` puis les migrations (section 1.2).
4. Deployer/confirmer le store de pseudonymisation sur `reseau-store` (section 1.4).

   4bis. **Prealable : sections 3.1 et 4.4 reecrites** pour les reseaux
   internes (sauvegarde depuis un conteneur sur `edutrack_app_net` ; job
   ETL dans un conteneur attache a etl, store et app). Puis executer la
   **phase B** de la batterie (inventaire des reseaux et
   des variables du portail, puis 12 executions contre les conteneurs
   reels), archiver le resultat (section 2.2). Ne pas continuer si
   l'inventaire montre un reseau en plus ou une variable d'identifiant dans
   le portail.
5. Unite pilote decidee - Laayoune (section 4.2). Extraire du catalogue
   reel de la source (requetes c/d/e, section 4.1, deja ciblees sur
   `ECOLE_LAAYOUNE_PRIMAIRE`) les niveaux/matieres/periodes a peupler -
   jamais une saisie a la main.
6. Peupler les referentiels reels pour Laayoune uniquement, et les
   TREIZE correspondances dans `source_unit_mappings` (decision du
   27/11/2026 - section 4.1), a partir des resultats de ces requetes.
7. Rejouer le controle de couverture des correspondances (section 4.1) -
   zero ligne attendue pour les 13 valeurs. Ne pas continuer sinon.
8. **RESOLU** : filtre d'unite optionnel ajoute a `readSourceGrades`/
   `readSourceAverages` et au CLI (section 4.3bis, option A), verifie
   par un test dedie dans les deux sens.
9. Sauvegarder la base applicative (section 3.1).
10. Lancer le chargement filtre sur Laayoune dans le conteneur
    `edutrack-etl:$SHA` (image construite en section 1.5). Suivre la
    section 4.4, etapes 0 a 6 : attacher, executer, detacher, puis
    controler. Arguments du job : `"2025-2026" "ECOLE_LAAYOUNE_PRIMAIRE"`.
11. Verifier les sept points de la section 4.5 avant de considerer le run
    bon - en particulier (e), la comparaison du nombre de notes au
    nombre de notes de la source pour Laayoune.
12. Si un des criteres de la section 5 est rencontre : retour arriere par
    retrait cible (section 3.2, option A), investiguer, corriger,
    recommencer a partir de l'etape 5, 6 ou 7 selon la cause.
13. Une fois ce chargement pilote confirme bon, lancer le MEME chargement
    SANS le troisieme argument (section 4.4) pour les 12 autres unites -
    leurs correspondances sont deja saisies depuis l'etape 6, leurs
    referentiels propres restent a peupler avant ce second run, meme
    methode qu'a l'etape 5/6 pour Laayoune. Meme cycle de la section 4.4
    (etapes 0 a 6), avec pour seul argument `"2025-2026"`.
    Retour arriere d'une seule unite dans ce second run, si besoin :
    retrait cible PAR UNITE (section 3.2).
