# Déploiement du portail — réglages obligatoires

Dossier de déploiement du portail SvelteKit (`portail/`, `adapter-node`). Il rassemble les réglages dont le comportement de
sécurité ou d'usage dépend et qui ne se voient pas dans le code. À relire à chaque déploiement ; une ligne ajoutée ici vaut
mieux qu'un réglage deviné. Dernière mise à jour : 04/12/2026.

| Variable | Valeur attendue | Si absente ou fausse |
|---|---|---|
| `PORTAIL_INSTANCES` | `1` | **le portail refuse de démarrer** (voir 1) |
| `BODY_SIZE_LIMIT` | `5242880` (5 Mo) | fichiers de plus de 512 Ko rejetés par l'adaptateur, message générique (voir 2) |
| `ORIGIN` | l'origine publique exacte (`https://…`) | les POST légitimes sont refusés (contrôle CSRF) |
| `IMPORT_WORKER_PATH` | chemin du fichier `src/import-affectations/lecture-worker.mjs` tel que déployé | défaut valable en dev seulement (`<cwd>/../src/...`) ; sans lui l'import échoue (voir 3) |

## 1. Instance unique obligatoire (jeton d'application des imports)

L'écran `/admin/import` fait deux requêtes : un aperçu (qui n'écrit rien) puis l'application. Le jeton qui relie les deux est
**gardé dans la mémoire du processus** (`src/import-affectations/service.ts`) : à usage unique, lié à l'utilisateur, valable
15 minutes. Avec plus d'une instance, l'aperçu et l'application peuvent tomber sur deux processus ; l'import échoue alors à
tort. **La sécurité n'est pas en cause** : un jeton émis par une instance et présenté à une autre est simplement inconnu, donc
refusé ; il ne peut pas être rejoué ailleurs, et « usage unique » et « lié à l'utilisateur » tiennent. Ce qui se dégrade est la
**disponibilité**, et l'échec est visible (un import qui échoue selon l'instance atteinte).

Pour éviter cette panne incompréhensible, le portail **refuse de démarrer** si `PORTAIL_INSTANCES` n'est pas déclaré à `1` (jamais de valeur par défaut), ni si `WEB_CONCURRENCY` > 1, ni sous
une instance pm2 supplémentaire, ni dans un worker du module `cluster` (`src/import-affectations/instance-unique.ts`, testé sur
la construction de production : `tests/portail/csrf-production.test.js`). Limite assumée : une réplication faite par
l'orchestrateur (N conteneurs identiques) ne peut pas être détectée depuis un processus ; c'est la déclaration obligatoire, posée
dans la configuration de déploiement, qui engage l'exploitant.

**Solution durable le jour où la réplication est voulue : stocker les jetons d'application en base** (table dédiée : jeton haché,
utilisateur, empreinte du fichier et lignes analysées, expiration, suppression à l'usage), puis retirer ce contrôle. Ce n'est pas
fait aujourd'hui ; ne pas contourner le contrôle en posant `PORTAIL_INSTANCES=1` sur un portail répliqué.

## 2. `BODY_SIZE_LIMIT` : aligner l'adaptateur sur la garde, jamais l'inverse

La garde du lecteur accepte un fichier jusqu'à **5 Mo** (`LIMITES_PAR_DEFAUT.tailleFichier`, `src/import-affectations/garde-archive.ts`).
L'adaptateur Node, lui, plafonne le corps d'une requête à **512 Ko par défaut** (`BODY_SIZE_LIMIT`, constaté dans
`portail/build/server/adapter-node-handler.js` : `env("BODY_SIZE_LIMIT", "512K")`).

- **Au déploiement, régler `BODY_SIZE_LIMIT=5242880`** (5 Mo, 5 × 1024 × 1024). On aligne l'adaptateur sur la garde, pas l'inverse :
  c'est la garde qui sait expliquer un refus.
- **Conséquence tant que ce n'est pas fait** : un fichier de 600 Ko (ou tout fichier de plus de 512 Ko) est rejeté par l'adaptateur
  avec une **erreur générique** (« request body size exceeded BODY_SIZE_LIMIT of 524288 », page d'erreur de SvelteKit) **avant**
  que la garde n'ait pu écrire « fichier trop volumineux » avec sa consigne. Le directeur ne voit pas le motif. Un canevas généré
  pèse environ 100 Ko, donc le cas ne se présente pas avec les fichiers de dev ; il se présentera avec un vrai canevas de plusieurs
  centaines de lignes enrichi de mise en forme.
- Non vérifié de bout en bout (il faut une session authentifiée pour atteindre la lecture du corps) : constaté dans le code de
  l'adaptateur, pas reproduit par un test.
- Le serveur de dev (`vite dev`) n'applique pas cette limite : le comportement de dev ne représente pas la production.

## 3. Worker de lecture

La lecture du classeur se fait dans un `worker_thread` (mémoire 192 Mo, délai 15 s). Le fichier du worker
(`lecture-worker.mjs`) est chargé par chemin, il n'est **pas** empaqueté par Vite. À la construction de production, le déployer à côté
du portail avec ses dépendances (`read-excel-file`, `fflate`, installées par `npm ci --omit=dev` à la racine) et renseigner
`IMPORT_WORKER_PATH`. Vérifié dans l'image de dev (Alpine, Node 24) ; à revérifier dans l'image de production.

## 4. Autres rappels

- Pas de CSP posée aujourd'hui (voir `docs/dev/generateur-donnees-fictives.md`) : à traiter avant la production.
- Cookie `secure` dérivé de `PORTAIL_ORIGIN` (désactivé en `http://localhost`).
- Aucun contournement d'authentification n'existe, en dev comme en production. Forger une session de développement est encadré par `docs/dev/regle-sessions-forgees.md` (dev, données fictives, annoncé avant ; jamais sur des données réelles).

## Fragilité connue : le build du portail ne marche que dans le conteneur (08/12/2026)

`vite build` lancé hors Docker échoue sur `SvelteKit error: env_invalid` : la validation de l'environnement (`portail/src/env.ts`) s'exécute pendant la construction et exige les variables du déploiement (secrets de session, origine, etc.). Constaté identique avec et sans les changements en cours, donc sans lien avec le module d'observation.

Pourquoi c'est une fragilité : une construction qui ne réussit que dans le conteneur ne peut pas être vérifiée en intégration continue ni sur un poste de développement sans reproduire tout le conteneur, et une erreur de construction n'apparaît qu'au déploiement. Piste, à arbitrer : ne valider l'environnement qu'au démarrage du serveur (pas pendant `vite build`), avec un test qui construit le portail sans variables. Non urgent.
