# HANDOFF.md - EduTrack360

Passation entre sessions. Mis a jour par l'agent au DERNIER commit de chaque tache. Depot PUBLIC : rien de confidentiel ici.

## Reprise en 5 lignes

1. `main` est au commit `61933d0` (PR n° 35 fusionnee) ; portail SvelteKit / Svelte 5 dans `portail/`, modules metier dans `src/`, tests dans `tests/`.
2. Les pages `/`, `/observations` et `/observations/[id]` suivent le theme (clair, sombre, Systeme) ; `/admin/import` et les pages d'erreur restent en clair.
3. `EditeurFiche.svelte` est aux jetons `--et-*` et ses comportements sont figes par 96 tests de caracterisation en jsdom (`tests/portail/editeur/`), defauts connus compris.
4. Ordre prevu : #15 (lot 3 de l'editeur), apres la fusion de la branche de l'issue #31 ; le defaut n°14 est corrige et fusionne (PR n° 28), le reste (n°27) est fige par un test « DEFAUT CONNU ».
5. Une tache = une issue = une branche = une PR ; lire `AGENTS.md`, ce fichier, puis l'issue ; rien d'autre.

## Tâche en cours

- Issue : #31 (verrouillage racine : `cross-spawn` 7.1.2, `minimatch` 11.0.22, `package.json` inchange). Controles locaux verts ; arbre de production identique.
- Branche : `chore/maj-verrouillage-31`, creee depuis `main` (`61933d0`) ; PR non creee (demande explicite requise). L'image « migrations » installe les dependances de developpement depuis ce lock.
- Dernier commit : voir `git log -1` sur la branche (un fichier ne peut pas citer son propre hash).
- CI : verte sur le commit du verrouillage (workflows `CI` et `Secret scan`) ; voir l'onglet Actions pour le dernier commit.

## Fait

Pull requests fusionnees dans `main` :
- n° 4 : identite, themes clair/sombre, registre de modules d'accueil.
- Lot T et correctif du garde-fou (tests et garde-fous du portail).
- n° 7 : lot 0, en-tete commun et pages d'erreur.
- n° 8 : lot S, blocs collants de la fiche en direct ; ADR 0009 accepte.
- n° 9 : lot 1, conteneur de page commun (contenu a 1400 px, `.conteneur-page`).
- n° 10 : theme reapplique a chaque navigation cote client (`themeEffectif` dans le layout racine).
- n° 11 : lot 2, bloc `<style>` de `EditeurFiche` aux jetons (jetons de trait, d'echelle de texte, de dimension).
- n° 12 : lot 5a, `/observations/[id]` ajoutee a `PAGES_THEMEES` ; la fiche suit le theme.
- n° 24 : processus des agents (AGENTS.md, HANDOFF.md, modeles GitHub, issues #13 a #23).

- n° 26 : tests de caracterisation de l'editeur (issue #13) : `jsdom` 29.1.1, projets Vitest `unitaire` et `editeur`, doublures de `$app/*`, 84 tests (1447 -> 1531 au total).

- n° 28 : defaut n°14 (issue #14, option B) : a l'ouverture, le report des chronometres est differe tant qu'une copie est proposee, puis fait apres « Reprendre » ou « Abandonner »
(le chronometre arrete et touche l'emporte sur la copie). Sans copie, « Non enregistré » n'apparait que si une duree locale differe du serveur. 96 tests. Reste : #27 (geste pendant la banniere, fige par 2 tests « DEFAUT CONNU n°27 ») ; lien avec #18 (c) : chronometres sans date.

## Reste à faire

Issues ouvertes (etiquettes `priorite:*` et `type:*`) ; ordre suggere :
1. #27 geste pendant que la banniere de copie est affichee (apres #14) ; arbitrage a faire : nouvelle saisie sauvegardee a part ou bloquee jusqu'au choix.
2. #15 lot 3 de l'editeur (etats, icones, avis), puis #18 defauts mineurs de l'editeur (le cas c est lie a #14).
3. #16 lot 4 : `/admin/import` aux jetons, puis ajout a `PAGES_THEMEES` en derniere etape ; #17 pages d'erreur et theme.
4. Dettes issues du triage de `npm audit` : #30 controle d'`unzipper-esm` (fait : non touche ; fermeture a decider), #31 verrouillage (fait, en attente de PR), #34 durcir la lecture des archives xlsx, #32 `node-pg-migrate` 9.0.1 (basse ; autorisation ecrite et un seul changement de production par jour). Autres dettes : #20 ADR 0010, #21 CSP, #22 test intermittent, #23 navigateurs Firefox et Safari.

## Décisions en attente du directeur de projet

- Regle de protection de `main` sur GitHub (a activer par le directeur de projet ; ne pas la configurer).
- Issue #19 : triage fait, decisions prises : #30, #31, #32 crees ; rien a corriger pour `exceljs`, `unzipper` 0.10 et `uuid` (dependances de developpement, risque accepte).
- Matrice des roles non signee : la table `VISIBILITE` des modules d'accueil reste PROVISOIRE.
- Role `admin_fonctionnel_central` : arbitrage en attente sur l'acces aux fiches (ADR 0008).
- ADR 0010 : chiffres des exigences non fonctionnelles (utilisateurs, pointes, temps de reponse, RPO/RTO) a renseigner.

## Pièges et interdits

- Jamais de donnee reelle, de secret ni de contenu de gouvernance dans le depot, les issues ou les PR.
- Session forgee : uniquement sur le portail de developpement, compte fictif, apres annonce ET accord explicite du directeur de projet pour
  chaque usage (`docs/dev/regle-sessions-forgees.md`) ; jamais en production ; ne jamais lire ni afficher le secret de session.
- `EditeurFiche` : l'enveloppe collante, la limite de 25vh et les avis hors zone a defilement sont verrouilles par des tests ; ne pas les toucher sans issue.
- Tests de l'editeur : `npx vitest run --project editeur` (jsdom, ~12 s). Chaque fichier porte `// @vitest-environment jsdom` ; ne pas mettre jsdom dans le projet `unitaire`.
  Les doublures (`tests/portail/editeur/doublures/`) remplacent `$app/forms` (vrai decodeur `devalue` du portail) et `$app/navigation`. Le projet `editeur` a besoin
  du plugin Svelte du portail (`npm ci --prefix portail`) ; sans lui, la configuration se charge quand meme (job `tests/deny + tests/auth`) et ces tests echoueraient bruyamment.
- Un test « DEFAUT CONNU n°X » decrit le comportement ACTUEL ; le commentaire « A LA CORRECTION » indique l'assertion a inverser. Ne pas l'affaiblir : le reecrire.
- `fileParallelism: false` est pose a la racine ET dans chaque projet : les fichiers s'executent un par un (mesure : 0 chevauchement avant et apres). L'ordre des fichiers varie d'un lancement a l'autre avec le cache de Vitest (observe entre deux lancements de la configuration actuelle) : ne jamais en dependre ; les tests editeur ne touchent a aucune base.
- CI : les tests de l'editeur tournent dans le job `portail-csrf-production` (`npx vitest run tests/portail`, Node 24 seulement) ; la matrice Node 22.14.0 ne lance que `tests/deny tests/auth`. Le projet `editeur` a aussi ete execute en local sous Node 22.14.0 (84 tests verts).
- Aucun `overflow`, `transform`, `filter` ni `contain` sur `html`, `body`, `main` ni le conteneur de page (cela casse les blocs collants).
- Une route n'entre dans `PAGES_THEMEES` qu'en derniere etape de sa migration aux jetons ; aucune couleur litterale dans une route themee.
- `npm run db:test:down` efface les volumes : apres, rejouer les etapes de `.github/workflows/ci.yml` avant les tests.
- Un test existant ne se modifie pas pour le faire passer ; l'expliquer avant et ne jamais l'affaiblir.
- La CI teste Node 22.14.0 et 24 : verifier les dependances de developpement contre cette contrainte.
- Sous Windows, une copie de travail peut etre en CRLF alors que Git stocke du LF : normaliser avant de comparer deux versions d'un fichier.

## Commandes utiles

- Controles : `npm run lint` ; `npm run typecheck` (tsc) ; `npm run typecheck:portail` (svelte-check) ; `npm test` (vitest run).
- Base de test : `npm run db:test:up` puis, si la base est neuve, roles (`infra/bootstrap-roles.sql`), store
  (`infra/pseudonym-store/bootstrap.sql`), `npx node-pg-migrate up`, `bash infra/etl-job-test/bootstrap.sh` ; arret : `npm run db:test:down`.
- Tests du portail seulement : `npx vitest run tests/portail` ; un fichier : `npx vitest run tests/portail/<fichier>`.
- GitHub : `gh auth status` (doit montrer GDGSR-APP) ; `gh issue view <n>` ; `gh run list --branch <branche>`.
