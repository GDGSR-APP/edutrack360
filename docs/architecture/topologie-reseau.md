# Topologie reseau (Phase 0)

Statut : conception actee, **pas encore deployee**. Le deploiement reel des
reseaux Docker se fait sur GDServer (VPS, Coolify), hors de portee de cette
session de travail (pas d'acces SSH/Coolify depuis cet environnement). Ce
document est le cahier des charges a executer par le directeur de projet, et
la reference pour le test de connectivite negatif. Document d'execution :
`infra/reseaux-docker/etape-1-reseaux-et-tests.md`.

## Historique des revisions

- **27/11/2026** (demande explicite du directeur de projet) : la base
  applicative recoit son **propre** reseau, distinct de celui du portail. Le
  portail est attache aux deux, la base au sien seul.
- **01/12/2026** (decision du directeur de projet, **changement de
  conception**) : le store de pseudonymisation quitte le reseau de l'ETL
  pour un **quatrieme reseau, interne** (`reseau-store`, sans sortie). Raison
  ci-dessous. Les reseaux recoivent aussi des noms Docker prefixes
  `edutrack_`, car GDServer heberge d'autres piles sous Coolify.

### Raison du quatrieme reseau : supprimer la sortie du store

Dans la version du 27/11, le store etait attache a `reseau-etl`. Ce reseau
ne peut pas etre interne : l'ETL doit lire la Supabase source. Or tout
conteneur d'un reseau bridge non interne a la sortie NAT de ce reseau. Le
store heritait donc de la sortie de l'ETL, vers la source et vers internet.

L'isolation physique du store (ADR 0003) protege l'entree : aucun role
applicatif n'existe dans ce conteneur. Mais un store qui peut sortir peut
aussi exfiltrer la table de correspondance (`code_massar` -> pseudonyme),
la seule donnee du systeme qui defait la pseudonymisation. La sortie du
store vidait de son sens la separation physique.

Le chemin **entrant** ETL -> store est identique dans les deux versions,
puisque l'ETL rejoint le store dans tous les cas. Ce qui change, c'est la
**sortie** du store, qui disparait. L'ETL reste le seul pont entre les
reseaux, ce qui est sa fonction.

## Composants et reseaux

| Reseau (nom logique) | Nom Docker sur GDServer | Interne (`--internal`) | Sortie vers l'exterieur |
|---|---|---|---|
| `reseau-portail` | `edutrack_portail_net` | non | oui (Google, cf. risque residuel) |
| `reseau-base-applicative` | `edutrack_app_net` | **oui** | aucune |
| `reseau-etl` | `edutrack_etl_net` | non | oui (Supabase source) |
| `reseau-store` | `edutrack_store_net` | **oui** | aucune |

| Composant | Nature | Reseau(x) Docker | Duree de vie |
|---|---|---|---|
| Portail (API + UI) | Service permanent | `reseau-portail` + `reseau-base-applicative` | Permanent |
| Base applicative (Postgres) | Conteneur dedie, gere par Coolify | `reseau-base-applicative` **seul** | Permanent |
| ETL | **Job ponctuel, pas un service** | `reseau-etl` en permanence ; attache aussi a `reseau-base-applicative` **et** `reseau-store` pendant la duree du run seulement | Demarre a l'heure planifiee (ou a la demande, premier chargement), s'arrete a la fin du run. Jamais "up" en continu. |
| Store de correspondance pseudonymisation | Conteneur/volume dedie | `reseau-store` **seul** | Permanent, mais joignable seulement pendant un run ETL (seul l'ETL y est attache, et seulement pendant un run) |
| Supabase source (pile existante, **production**) | Hors de notre controle | **colocalisee sur GDServer**, sur ses propres reseaux Docker, jamais un des notres ; joignable par les ports qu'elle publie sur l'hote | Existe deja, tourne en continu (y compris son service de metadonnees non authentifie, cf. document de signalement). Jamais modifiee ni redeployee par ce projet. |

Quatre reseaux Docker sous notre controle, aucun partage par defaut entre
eux. Seul le portail est attache en permanence a deux reseaux (besoin reel :
servir l'API et lire/ecrire sa base). Seul l'ETL s'attache temporairement a
d'autres reseaux que le sien, et seulement pendant un run.

## Principe (point 1)

L'ETL est le seul composant qui touche les trois mondes : la Supabase source,
la base applicative, et le store de correspondance. C'est le point le plus
sensible de la topologie - **precisement pourquoi il n'est pas un service
permanent et n'est jamais sur le reseau du portail.**

- L'ETL s'execute comme **job ponctuel** (conteneur ephemere, declenche par une
  tache planifiee Coolify ou lance a la demande), jamais comme service
  `always-on`.
- Son reseau Docker (`reseau-etl`) est distinct des trois autres. Aucun
  conteneur du portail n'y est attache. L'ETL n'est attache a
  `reseau-base-applicative` et `reseau-store` que le temps d'un run
  (attachement pose au debut du run, retire a la fin).
- Le store de correspondance vit uniquement sur `reseau-store`, interne :
  il n'a **aucune sortie**, ni vers la source ni vers internet. Le role
  `app_role` n'a ni grant ni route reseau vers lui, et le portail n'est
  jamais attache a `reseau-store`.
- La base applicative vit uniquement sur `reseau-base-applicative`, interne :
  aucune sortie. Consequence operationnelle : la sauvegarde se fait depuis un
  conteneur attache a ce reseau, pas depuis l'hote.

## Risque residuel assume : sortie du portail (test 2)

**Decision du directeur de projet (01/12/2026)** : le portail doit sortir vers
Google pour l'authentification Workspace (recuperation des cles publiques,
echange du code cote serveur). `reseau-portail` ne peut donc pas etre
interne. Le portail peut alors ouvrir une connexion vers l'adresse de la
Supabase source : **le test 2 est non conforme par conception.** La topologie
n'est pas tordue pour ce cas.

Controles compensatoires :

1. **Le portail ne detient aucun identifiant de la source.** La seule
   variable qui porte une chaine de connexion a la source,
   `ETL_SOURCE_READER_DATABASE_URL`, n'est lue que par `src/etl/config.ts`.
   Aucun code du portail ne la lit. Il faut verifier au deploiement qu'elle
   est absente de l'environnement du conteneur portail : inventaire de la
   phase B, noms de variables seulement, jamais les valeurs.
2. **`app_role`, le role du portail, n'a aucun GRANT table direct (A1)**
   dans la base applicative. Il ne lit qu'a travers des vues filtrees par
   unite. Cette propriete est verifiee en permanence par
   `tests/deny/a1-zero-grant.test.js`.

**L'ecart n'est pas propre au portail : il est inherent a la colocation.**
La Supabase source tourne sur GDServer, le meme hote que nos reseaux. Sur
cet hote, **tout reseau Docker non `--internal` atteint la source** : les
conteneurs y sortent par le NAT de l'hote vers une adresse locale, sauf
filtrage au pare-feu de l'hote. Cela vaut pour `edutrack_etl_net` (c'est
son role), pour `edutrack_portail_net`, et pour les reseaux des autres piles
Coolify de GDServer. Rendre le portail interne ne fermerait donc pas une
exposition propre a EduTrack360. Seuls `--internal` (base, store) ou un
filtrage au pare-feu de l'hote ferment ce chemin.

Corollaire a verifier, et non supposer : un reseau `--internal` peut lui
aussi joindre l'hote par l'IP de passerelle de son propre bridge, selon la
version de Docker et l'adresse d'ecoute du port publie par la pile Supabase.
Les variantes `-gw` des tests 4 et 5 le verifient. Un `-gw` en succes se
corrige au pare-feu de l'hote, jamais en touchant la pile Supabase.

Limite de ces controles : ils restreignent ce qu'un portail compromis peut
faire de ce chemin, ils ne le ferment pas. Ce qui reste ouvert depend de
l'authentification cote source, et donc des acces de lecture etendue
preexistants sur la source, deja signales dans
`docs/phase0/controles-en-attente.md`.

## Test de connectivite negatif (porte de Phase 0, a executer sur GDServer)

**Revise (01/12/2026)** : 8 tests, en deux phases (A : avant deploiement,
contre des doublures ; B : contre les conteneurs reels, avant le premier
chargement). Chaque test declare l'etat ou il s'execute : hors run, ou
pendant un run (ETL attache a `reseau-base-applicative` et `reseau-store`).
Chaque test negatif a un temoin positif, et chaque cible conteneur est testee
par son nom et par son IP.

| # | Paire | Etat(s) | Attendu |
|---|---|---|---|
| 1 | portail -> store | hors run et pendant un run | echec |
| 2 | portail -> Supabase source | hors run | **succes, non conforme par conception** (risque residuel assume ci-dessus) |
| 3 | base applicative -> store | hors run et pendant un run | echec |
| 4 | base applicative -> Supabase source | hors run | echec |
| 5 | store -> Supabase source et sortie internet | hors run et pendant un run | echec |
| 6 | ETL hors execution -> base applicative et store (doit etre detache des deux) | hors run seulement | echec |
| 7 | ETL -> portail | hors run | echec |
| 8 | base applicative et store : aucun port publie sur l'hote | indifferent (phase B) | sortie vide |

En phase B s'ajoute un inventaire des reseaux de chaque conteneur : tout
reseau en plus de ceux du tableau "Composants et reseaux" est un arret.

Le sens "la source vers nous" n'est pas un test de reseau Docker mais une
question de pare-feu de GDServer (refuser toute connexion entrante non
sollicitee) - **hors de portee de ce document reseau**, a verifier
separement.

Ce test n'a pas encore ete execute - il requiert les reseaux Docker reels
sur GDServer, que cette session ne peut pas creer ni interroger.

## Ce qui reste a faire (hors de portee de cette session)

- Creation reelle des quatre reseaux sur GDServer.
- Attachement des conteneurs aux bons reseaux (le portail aux deux
  premiers ; la base au second seul ; le store au quatrieme seul ; l'ETL au
  troisieme en permanence, au second et au quatrieme pendant un run
  seulement).
- Execution effective des phases A et B de la batterie, et archivage du
  resultat.
