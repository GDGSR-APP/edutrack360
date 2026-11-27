# Topologie reseau (Phase 0)

Statut : conception actee, **pas encore deployee**. Le deploiement reel des
reseaux Docker se fait sur le VPS/Coolify, hors de portee de cette session de
travail (pas d'acces SSH/Coolify depuis cet environnement). Ce document est le
cahier des charges a executer par le directeur de projet (ou une session avec
acces au VPS), et la reference pour le test de connectivite negatif.

## Composants et reseaux

**Mise a jour (27/11/2026, demande explicite du directeur de projet en
preparant le dossier du premier chargement reel)** : la base applicative
recoit son **propre** reseau Docker (`reseau-base-applicative`), distinct
de `reseau-portail` - elle ne le partage plus avec le portail. Le portail
est attache aux DEUX reseaux (`reseau-portail` pour son trafic
public/API, `reseau-base-applicative` pour atteindre sa base) ; la base
applicative n'est attachee qu'a `reseau-base-applicative` seul.

| Composant | Nature | Reseau(x) Docker | Duree de vie |
|---|---|---|---|
| Portail (API + UI) | Service permanent | `reseau-portail` + `reseau-base-applicative` | Permanent |
| Base applicative (Postgres) | Conteneur dedie, gere par Coolify | `reseau-base-applicative` **seul** | Permanent |
| ETL | **Job ponctuel, pas un service** | `reseau-etl` en permanence, attache aussi a `reseau-base-applicative` pendant la duree du run seulement | Demarre a l'heure planifiee (ou a la demande, premier chargement), s'arrete a la fin du run. Jamais "up" en continu. |
| Store de correspondance pseudonymisation | Conteneur/volume dedie | `reseau-etl` uniquement | Permanent, mais joignable seulement pendant un run ETL |
| Supabase source (pile existante) | Hors de notre controle | reseau externe/distant, jamais un de nos reseaux Docker | Existe deja, tourne en continu (y compris son service de metadonnees non authentifie, cf. document de signalement) |

Trois reseaux Docker sous notre controle, aucun partage par defaut entre
eux : `reseau-portail`, `reseau-base-applicative`, `reseau-etl`. Seul le
portail est attache a deux d'entre eux (besoin reel : servir l'API et
lire/ecrire sa base) ; seul l'ETL s'attache temporairement a
`reseau-base-applicative` en plus du sien, et seulement pendant un run.

## Principe (point 1)

L'ETL est le seul composant qui touche les trois mondes : la Supabase source,
la base applicative, et le store de correspondance. C'est le point le plus
sensible de la topologie - **precisement pourquoi il n'est pas un service
permanent et n'est jamais sur le reseau du portail.**

- L'ETL s'execute comme **job ponctuel** (conteneur ephemere, declenche par une
  tache planifiee Coolify ou lance a la demande), jamais comme service
  `always-on`.
- Son reseau Docker (`reseau-etl`) est distinct de `reseau-portail` ET de
  `reseau-base-applicative`. Aucun conteneur du portail n'est attache a
  `reseau-etl`, et reciproquement l'ETL n'est attache a
  `reseau-base-applicative` que le temps d'ecrire dans la base applicative
  (attachement pose au debut du run, retire a la fin).
- Le store de correspondance pseudonymisation vit uniquement sur `reseau-etl`.
  Le role `app_role` n'a ni grant ni route reseau vers lui, et le portail
  n'est jamais attache a `reseau-etl`.

## Test de connectivite negatif (porte de Phase 0, a executer sur le VPS)

**Revise (27/11/2026)** : la demande du directeur de projet est explicitement
**dans les deux sens**, pas seulement depuis le portail. Entre les reseaux que
nous controlons (`reseau-portail`, `reseau-base-applicative`, `reseau-etl`),
chaque paire doit echouer dans LES DEUX sens :

1. Depuis un conteneur ephemere attache a `reseau-portail` (hors du portail
   lui-meme, pour ne rien perturber) : connexion vers un conteneur ephemere
   attache a `reseau-etl` seul -> doit echouer.
2. Depuis un conteneur ephemere attache a `reseau-etl` : connexion vers un
   conteneur ephemere attache a `reseau-portail` seul -> doit echouer.
3. Verifier que la base applicative n'expose aucun port publie sur l'hote
   Docker (`docker port <conteneur-base-applicative>` doit ne rien lister) -
   sinon elle serait joignable en contournant entierement les reseaux Docker,
   quelle que soit leur segmentation.

Vers la Supabase source, **un seul sens est testable depuis chez nous** - nous
n'avons pas de conteneur sur son reseau pour tester l'autre sens :

4. Depuis un conteneur attache a `reseau-portail` : tentative de connexion
   vers l'hote/port de la Supabase source -> doit echouer (timeout ou refus,
   pas de reponse applicative).
5. Depuis un conteneur attache a `reseau-portail` : tentative de connexion
   vers l'hote/port du store de correspondance pseudonymisation -> doit
   echouer.

Le sens "la source ou le store vers nous" n'est pas un test de reseau Docker
mais une question de pare-feu du VPS lui-meme (refuser toute connexion
entrante non sollicitee) - **hors de portee de ce document reseau**, a
verifier separement au niveau de la configuration du VPS/Coolify.

Ce test n'a pas encore ete execute - il requiert les reseaux Docker reels sur
le VPS, que cette session ne peut pas creer ni interroger.

## Ce qui reste a faire (hors de portee de cette session)

- Creation reelle de `reseau-portail`, `reseau-base-applicative` et
  `reseau-etl` sur Coolify.
- Attachement des conteneurs existants/a venir aux bons reseaux (le portail
  aux deux premiers, l'ETL au troisieme en permanence et au second pendant un
  run seulement).
- Execution effective de la batterie de tests de connectivite negatifs
  ci-dessus (les cinq points) et archivage du resultat.
