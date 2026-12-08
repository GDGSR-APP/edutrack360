# Environnement de dev local et generateur de donnees fictives

Contraintes permanentes : rien sur GDServer ni contre la production ; aucune
donnee reelle d'eleve ou d'enseignant nulle part ; l'ETL ne peuple jamais la
base locale.

## Utilisation

```bash
# 1. Monter l'environnement (etape 1) - bases, roles, 19 migrations
docker compose -f infra/dev/docker-compose.dev.yml up -d --build --wait
bash infra/dev/verifier-dev.sh                       # migrations + isolation (31 controles)

# 2. Generer les donnees fictives (rejouable, sans doublon)
docker compose -f infra/dev/docker-compose.dev.yml --profile donnees run --rm --build generateur --evaluations
bash infra/dev/verifier-donnees.sh                   # structure + cas limites + alias d'import

# 3. AMORCAGES DE REFERENCE, apres le generateur (les unites n'existent qu'apres lui). Sans eux, /admin/import rejette
#    TOUT fichier legitime (« Etablissement inconnu ou hors perimetre ») : la table import_unit_aliases est vide apres les migrations.
docker exec -i -e PGPASSWORD=edutrack_super_dev_local_only edutrack-dev-base-applicative   psql -U edutrack_super_dev -d edutrack_dev -v ON_ERROR_STOP=1 -q < infra/seeds/import-unit-aliases.sql   # 13 unites x 3 alias, idempotent
bash infra/dev/publier-referentiel-observation.sh    # referentiel d'observation versionne
bash infra/dev/verifier-donnees.sh                   # a rejouer : controle desormais les alias ET la resolution des 13 libelles
```

**Reconstruction a neuf = `down -v`, `up --build`, generateur, amorcages (etape 3), verifications.** Le seed d'alias n'est PAS
une migration (il depend des unites, que seul le generateur cree) : l'oublier laisse `verifier-dev.sh` au vert sur une base ou
l'import ne peut pas fonctionner ; c'est `verifier-donnees.sh` qui le detecte.

Options : `--classes-par-niveau=N` (defaut 1), `--eleves-par-classe=N`
(defaut 12, minimum 6), `--graine=TEXTE`, `--evaluations` (exporte le detail
CC1..EXCERT), `--sans-base` (fichiers seulement). Sorties dans
`infra/dev/sortie/` (ignore par git) : `affectations.csv`, `affectations/<UNITE>.csv` (un fichier par directeur), `cas-limites.json`,
`inscriptions.json`, `evaluations.json`.

Volume par defaut : 13 unites, 52 classes, ~493 eleves, ~6 900 notes,
~7 900 moyennes, 376 affectations, ~16 500 evaluations (export).

Garde-fous du generateur : refuse sans `EDUTRACK_DEV_SEED=oui`, si la base ne
finit pas par `_dev`, ou si l'hote n'est pas le conteneur de dev/local.
`src/dev` est retire avant la compilation de l'image ETL
(`infra/etl/Dockerfile`) : il n'entre jamais dans l'image de production.

## Cas limites deliberes (positions fixes, independantes du volume)

| Cas | Par unite | Forme dans la base |
|---|---|---|
| Notes manquantes | 1 (13) | 2 matieres sans aucune ligne, 1 matiere partielle |
| Arrivee au S2 | 1 (13) | lignes en S2, aucune en S1 |
| Inscrit puis transfere | 1 (13) | lignes en S1, aucune en S2 |
| Zero | 1 par lycee (4) | moyenne de matiere = 0 en S2 (distincte d'une note absente) |
| Classe a effectif tres faible | 1 (13) | classe `<niveau>-Z`, 2 eleves |
| Transfert entre unites | 1 au total | meme code eleve : S1 a SAFI-COLLEGE, S2 a YOUSSOUFIA-COLLEGE. **Regle metier absente** : voir `docs/phase0/controles-en-attente.md`, « Decisions metier en attente » |
| Enseignant affecte dans deux unites | 1 au total | meme courriel dans `affectations/BENGUERIR-COLLEGE.csv` et `affectations/BENGUERIR-LYCEE.csv` (ANGLAIS) ; l'import du canevas doit le supporter |

## Conventions de DEV, pas des regles metier

- La note matiere-periode est la **moyenne arithmetique simple** des
  evaluations comptees. Arbitrages **I4, I7 et cascade en attente** : score et
  classe restent provisoires ; le zero n'est traite d'aucune facon eliminatoire.
- Rattachement evaluation -> periode : CC1, CC2, ES1 en S1 ; CC3, CC4, ES2,
  EL, EXCERT en S2.
- Chaque matiere recoit toutes les evaluations du niveau.

## Ecarts entre la demande et le schema actuel

1. **Le schema n'a ni colonne « evaluation », ni table d'inscriptions, ni
   d'affectations.** `grades` est indexe par eleve x classe x matiere x periode.
   Le detail CC/ED/EL/ES/EXCERT, les inscriptions et les affectations sont donc
   exportes en fichiers, en attente des tables du module A v0.
2. **Le canevas d'affectations reel n'est pas dans le depot.** Le format
   (`unite;niveau;classe;matiere;enseignant;email`, separateur `;`, UTF-8 BOM)
   est une **hypothese**, isolee dans `src/dev/affectations.ts`. A remplacer
   par le modele envoye aux directeurs.
3. **ED, et EXCERT hors 1BAC** : niveaux d'application non precises, donc non
   generes. A confirmer.
4. L'annee scolaire de dev est `2026-2027` (la production charge `2025-2026`).

## Notes a traiter plus tard (consignees, non traitees ici)

1. **Portail de dev.** Ce sera un conteneur sur `reseau-portail` (qui publie
   5173) et `reseau-base-applicative`, avec montage du code pour le
   rechargement a chaud. Le chemin reste a verifier a l'etape du module A.
   Rappel : les reseaux de dev etant `internal` pour la base, aucune base n'est
   joignable depuis l'hote ; seul le portail l'est.
2. **`test_rls_probe`** est cree sans condition par `infra/bootstrap-roles.sql`
   et reste inchange en dev. **Decision a prendre avant le deploiement sur
   Coolify** : ce role ne doit pas exister en permanence dans la base
   applicative de production.
3. **Identifiants de lecture de la source.** La tache de migration ne doit pas
   porter les identifiants de lecture de la source. **Separation a faire avant
   la production.**

## Etape 3 - portail SvelteKit authentifie dans la topologie

```bash
# 1. creer infra/dev/.env.dev (modele : infra/dev/env-dev.exemple ; ignore par git :
#    verifier avec  git check-ignore -v infra/dev/.env.dev)
# 2. demarrer
docker compose -f infra/dev/docker-compose.dev.yml --profile portail up -d --build portail
# 3. ouvrir http://localhost:5173 , se connecter ; valeur hd recue visible dans :
docker logs edutrack-dev-portail          # (un refus y journalise le hd recu)
# 4. rattacher le compte a deux unites (amorcage unique)
bash infra/dev/rattacher-compte.sh <courriel> <UNITE> <UNITE>
# 5. (administrateur fonctionnel central) donner le ROLE, distinct du perimetre ;
#    puis ouvrir http://localhost:5173/admin/import et televerser un canevas .xlsx
#    (infra/dev/sortie/affectations/*.xlsx)
bash infra/dev/donner-role-admin.sh <courriel>
# 6. charger le referentiel enseignants (FICTIF) AVANT tout import : l'import ne cree jamais d'enseignant
bash infra/dev/charger-referentiel.sh <courriel>
# 7. publier le referentiel d'observation (versionne, immuable) : necessaire a la creation d'une fiche (/observations)
bash infra/dev/publier-referentiel-observation.sh
# 8. roles de l'observation (evaluateur, direction_pedagogique, cellule_centrale), en plus du perimetre (rattacher-compte.sh)
bash infra/dev/donner-role.sh <courriel> evaluateur
```

- Une page (`/`), connexion et deconnexion en actions de formulaire, et
  `/auth/callback` (URI de redirection imposee par Google). Rien d'autre.
- Reutilise `src/auth` et `src/data-access` (imports `#src/...`), donc les controles
  de jeton deja testes : emetteur, audience, expiration, signature, `hd`,
  `email_verified`, plus state, nonce et PKCE. Aucun contournement de dev.
- La page lit courriel et perimetre en base (`v_my_profile`, `v_my_unit_grants`,
  `v_units`) avec le contexte RLS de l'utilisateur. Les unites hors perimetre ne
  quittent PAS le serveur : l'ecran affiche seulement « N autres unites du reseau :
  hors de votre perimetre. Aucune donnee, aucun nom, aucune classe n'est visible »
  (verifie : aucun nom des 11 autres dans le HTML ; `app_role` ne voit des classes
  que des 2 unites rattachees).
- SvelteKit 3 : configuration dans `vite.config.js` (plus de `svelte.config.js`),
  variables declarees dans `portail/src/env.ts` (`defineEnvVars`, `$app/env/private`),
  `#lib` et `#src` via `imports` de `portail/package.json`.
- Seuls `portail/src` et `src` sont montes (rechargement a chaud par polling Vite) ;
  modifier la config du portail ou ses dependances demande `--build`.

### Faits verifies (execution reelle, identifiants Google factices)

Rechargement a chaud en ~2 s ; chemin connecte et perimetre "2 sur 13" avec 11 unites
barrees ; cookie falsifie = pas de session ; login = 303 vers accounts.google.com
(PKCE S256, state, nonce, `openid email profile`) ; callback sans cookie de flux =
refus. **Pas verifie** : un echange reel avec Google (jamais exerce contre un vrai
compte avant le premier login de dev) et SameSite dans un navigateur reel.

### Points d'attention

- **CSRF** : SvelteKit ne l'applique PAS en mode dev (`if (!__SVELTEKIT_DEV__)`). Verifie sur
  un build de production : origine hostile -> 403, sans `Origin` -> 403, origine propre -> 303.
  En production, **`ORIGIN` doit etre fixe** (adapter-node), sinon les POST legitimes
  sont refuses aussi.
- Cookie `secure` desactive en `http://localhost` (derive de `PORTAIL_ORIGIN`).
- Pas de CSP : seuls des en-tetes de base sont poses (nosniff, X-Frame-Options,
  Referrer-Policy, no-store). A traiter avant la production.
- La page de connexion refusee est generique ; le motif detaille reste dans le journal serveur.

### Dette consignee

- **L'administration n'a pas d'interface** (motif, inscrit UNE fois). Trois scripts bash font aujourd'hui, en dev, ce que
  l'ecran de l'administrateur fonctionnel central devra faire : `infra/dev/rattacher-compte.sh` (perimetres, ADR 0002),
  `infra/dev/donner-role-admin.sh` (roles, ADR 0004) et `infra/dev/charger-referentiel.sh` (referentiel des enseignants).
  Tous passent par les fonctions d'administration REELLES (jamais d'ecriture directe en table), donc l'audit est alimente et
  l'ecran futur n'aura qu'a appeler les memes fonctions. Ce sont des **amorcages**, pas des outils : a supprimer au fur et a
  mesure que l'ecran correspondant est livre. Tout nouveau script d'administration s'ajoute a cette liste, pas a une
  nouvelle section de dette.
  Entrees de la liste a ce jour : `donner-role.sh` (roles evaluateur, direction pedagogique, cellule centrale) et
  `voir-perimetre-enseignants.sh` (demonstration lecture seule, 07/12/2026).
- **MANQUE DU MODULE A (pas seulement du dev) : aucune vue sur le referentiel des enseignants.** L'administrateur fonctionnel
  central tient ce referentiel : il lui faut un ecran de consultation (decision du directeur de projet, 07/12/2026), qui rendra
  `voir-perimetre-enseignants.sh` inutile. Les enseignants sans affectation y seront visibles de lui seul (v_teachers). L'ecran
  de preparation d'observation, lui, ne couvrira que les enseignants AFFECTES.

### Preuve que le test CSRF peut echouer (`tests/portail/csrf-production.test.js`)

Le test construit le portail (`vite build`) et lance `node build` : SvelteKit
n'applique pas le controle d'origine en dev. Six tests dont deux temoins positifs
(page servie ; POST d'origine legitime -> 303), pour qu'un 403 ne puisse pas venir
d'une autre cause. Execute en CI (job `portail-csrf-production`), pas encore observe
sur GitHub (Node 22.13 en CI, 24 en local).

| Etat | Resultat |
|---|---|
| Protection en place | 6 / 6 passent |
| `csrf: { trustedOrigins: ["http://evil.example"] }` ajoute a `vite.config.js` | 2 echecs : POST hostile -> **303 au lieu de 403** ; login hostile -> **303 au lieu de 403** |
| Configuration retablie (diff vide avec l'original) | 6 / 6 passent |

Limite : un `trustedOrigins` mal place est detecte ; une regression qui ferait tourner la
CI contre `vite dev` ne l'est pas (le test construit toujours la production).

### Correction : code d'unite El Jadida

Le generateur avait `ELJADIDA-PRIMAIRE` ; le dossier de chargement (colonne 4, proposition
de cette session) dit `EL_JADIDA-PRIMAIRE`. Aligne sur le dossier. Les identifiants
derivant du code, la base de dev a ete recreee (`down -v`). `rattacher-compte.sh`
accepte maintenant `_`. Le generateur vide `infra/dev/sortie/affectations/` a chaque
execution (un canevas d'unite renommee ne survit plus).

### Versions de TypeScript - option A retenue (03/12/2026) : une seule version, 6.0.x

Decision du directeur de projet : une seule version partout. Raison : `src/auth` et
`src/data-access` portent A1 et les six controles de jeton ; les verifier en 5.9.3 et les
compiler en 6.0.3 aurait cree une divergence silencieuse.

- Racine ET portail : `typescript ~6.0.3` (tilde : `typescript-eslint` 8.73 n'accepte que `<6.1.0`).
- Racine : `tsconfig.json` gagne `"ignoreDeprecations": "6.0"` et `"rootDir": "./src"` (TS 6 ne
  deduit plus `rootDir` : sans lui, `dist/` change de disposition et l'ENTRYPOINT
  `node dist/etl/cli.js` de l'image ETL casse - constate au build, corrige, images ETL /
  migrations / generateur reconstruites).
- Portail : `npm run typecheck:portail` (`svelte-check`, jamais lance avant : 16 erreurs reelles
  decouvertes et corrigees - type `Handle` deplace en v3, alias `#src` non resolu par TS).
- Lint : `npm run lint` = `eslint src portail/src`, avec `eslint-plugin-svelte` : A1 s'applique
  aussi aux `.svelte`.

### Garde-fou A1 sur le portail (`tests/portail/garde-fou-a1.test.js`)

Fichiers temoins (`portail/src/lib/server/temoin-a1-pg.temoin.ts` et `.svelte`) qui importent
`pg` a dessein, exclus du lint normal par leur CHEMIN EXACT. 7 tests : le lint echoue sur
chaque temoin ; temoins positifs (fichier propre, `npm run lint` sur le depot) ; le script
OFFICIEL echoue si un `.ts` ou un `.svelte` de `portail/src` importe `pg`.

| Etat | Resultat |
|---|---|
| Garde-fou actif | 7 / 7 |
| `lint` ramene a `eslint src` (le trou d'origine) | **2 echecs** : les deux tests du script officiel (code 0 au lieu d'un echec) |
| A1 retire des fichiers `.svelte` | **2 echecs** : temoin `.svelte` et script officiel `.svelte` |
| Configuration retablie (diffs vides) | 7 / 7 |

### Dette datee - `moduleResolution` (inscrite le 03/12/2026)

`tsconfig.json` utilise `moduleResolution: "node"` (node10), **deprecie en TypeScript 6 et
supprime en TypeScript 7**. Il n'est silencieux que grace a `ignoreDeprecations: "6.0"`.
**A faire AVANT TypeScript 7** (date de sortie non connue de cette session : ne pas
l'inventer ; le contrat est « avant d'autoriser TS >= 7 »). Constat annexe : sous
`module: node16`, `src/auth` fait `require()` de paquets ESM-seuls (openid-client,
iron-session), ce qui n'est valide qu'en Node >= 22.12 ; la migration doit trancher cela
(passer le code partage en ESM, ou `moduleResolution: bundler` pour le portail et un
tsconfig distinct pour l'ETL). Critere de sortie : `ignoreDeprecations` retire et
`npm run typecheck`, les builds d'images ETL/migrations et `typecheck:portail` passent.

### Node : decision et raison (03/12/2026)

SvelteKit 3.4.1 declare `engines.node >= 22.17` : l'image du portail (22.14.0) et la CI (22.13)
etaient hors support. Portail et outillage : **Node 24** (image `node:24.20.0-alpine`, CI).
Image ETL : reste en **22.14.0**, c'est le runtime de production de `src/etl` ; la CI execute
donc `deny-and-auth` en matrice **22.14.0 et 24**. Une CI uniquement en 24 ne testerait plus
le runtime reel de l'ETL.

### Canevas : un classeur Excel (.xlsx), pas un CSV (03/12/2026)

Les directeurs renvoient du `.xlsx` : l'import le lit DIRECTEMENT (convertir treize fichiers a la main
ferait reapparaitre les derives de separateur, de date et d'encodage). Le generateur produit un classeur de
la structure reelle (`src/dev/affectations.ts`, bibliotheque `exceljs`, DEPENDANCE DE DEV : l'audit y releve
`uuid` ; le lecteur de production sera choisi a l'etape de l'import, avec ses propres controles) :

- trois onglets `Consignes`, `Affectations`, `Listes` ; les donnees sont dans `Affectations` ;
- lignes 1-2 : titre et sous-titre FUSIONNES ; **ligne 3 : en-tete** ; ligne 4 : une aide par colonne, en
  italique (pas une donnee) ; lignes 5-7 : trois exemples grises ; **donnees a partir de la ligne 8** ;
- en-tete : `annee_scolaire;code_etablissement;matricule_enseignant;nom;prenom;discipline;niveau;code_classe;date_debut;date_fin` ;
  cle naturelle : matricule_enseignant + code_classe + discipline + annee_scolaire (matricule = ENSEIGNANT) ;
- listes deroulantes liees a `Listes` (annee, etablissement, discipline, niveau) sur les lignes 5 a 504 ;
  valeurs fermees : annee `2026-2027` ; discipline `Francais`, `Arabe`, `Mathematiques` (sans accent) ;
  niveau `4AP 5AP 6AP 1AC 2AC 3AC TC 1BAC 2BAC` ;
- dates : VRAIES dates Excel affichees `JJ/MM/AAAA` ; `date_fin` vide = jusqu'a la fin de l'annee ;
- libelle d'unite : `ECOLE <VILLE>_<CYCLE>`, sans accent, `ELJADIDA` en un mot (table `LIBELLE_CANEVAS`).

Les trois lignes d'exemple sont celles du directeur de projet, telles quelles (testees). **Invente ici** (aucun
modele reel fourni) : le texte des consignes et des aides, les intitules des colonnes de `Listes`, l'etendue de
la zone validee, les styles. Noms, prenoms et matricules : fictifs (`FICT-..`, `Fictif ..`).

Les fichiers normaux ont les lignes 5-7 videes (grisees) et les donnees des la ligne 8. Les disciplines du
canevas sont seulement trois : les autres matieres du cycle existent pour les notes mais n'ont pas
d'affectation (a confirmer : la liste fermee semble courte).

**Referentiel des enseignants** (`referentiel-enseignants.csv`, FICTIF, format PROVISOIRE : le format reel
n'est pas connu) : les 8 colonnes de la liste officielle (matricule, nom, prenom, emploi, discipline,
code_discipline, site, cycle). Tout matricule affecte y figure, plus un enseignant SANS affectation (cas
limite `enseignant_sans_affectation`) : invisible des vues de perimetre, visible de l'administrateur central.

`infra/dev/sortie/affectations-reconstruits/` (vide a chaque execution, `index.json` avec `motif_vise`) :
28 classeurs. `motif_vise` vaut un motif de quarantaine, `aucun` (doit etre lu), `fichier_rejete`
(structure invalide) ou `a_decider` (comportement PAS encore tranche).
- STRUCTURE : exemples non supprimes / lignes d'exemple SUPPRIMEES (donnees des la ligne 5) / exemples
  ecrases par des donnees ; ligne inseree avant l'en-tete ; ligne d'aide supprimee ; lignes vides
  intercalees ; onglet renomme ; en-tete renomme ;
- VALEURS COLLEES (la validation ne protege pas ce qu'on colle) : dates en texte, annee hors liste,
  espaces insecables, espaces/tabulation de fin ;
- HORS ZONE VALIDEE (ligne 604, unite vide), REFAITS A LA MAIN (faute, minuscules, code applicatif,
  `EL_JADIDA`), deux unites valides dans un fichier ;
- UN classeur par motif, une seule anomalie : `matricule_vide`, `matricule_inconnu`, `discipline_non_reconnue`,
  `classe_inexistante` (`4AP-Q`, code jamais genere : `4AP-Z` existe, petit effectif),
  `niveau_incoherent_avec_le_cycle`, `dates_incoherentes`, `ligne_incomplete`, `doublon_dans_le_fichier`.

Le generateur n'ecrit pas le comportement attendu : les regles appartiennent a l'import.
