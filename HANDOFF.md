# HANDOFF.md - EduTrack360

Passation entre sessions. Mis a jour par l'agent au DERNIER commit de chaque tache. Depot PUBLIC : rien de confidentiel ici.

## Reprise en 5 lignes

1. `main` est au commit `4531b2a` (PR n° 24 fusionnee) ; portail SvelteKit / Svelte 5 dans `portail/`, modules metier dans `src/`, tests dans `tests/`.
2. Les pages `/`, `/observations` et `/observations/[id]` suivent le theme (clair, sombre, Systeme) ; `/admin/import` et les pages d'erreur restent en clair.
3. `EditeurFiche.svelte` est aux jetons `--et-*` et ses comportements sont figes par 96 tests de caracterisation en jsdom (`tests/portail/editeur/`), defauts connus compris.
4. Prochaine tache suggeree : l'issue #15 (lot 3 de l'editeur) ; le defaut n°14 est corrige (branche `fix/editeur-copie-locale`, PR a demander), le reste (n°27) est fige par un test « DEFAUT CONNU ».
5. Une tache = une issue = une branche = une PR ; lire `AGENTS.md`, ce fichier, puis l'issue ; rien d'autre.

## Tâche en cours

- Issue : #14 (copie locale ecrasee a l'ouverture par les chronometres locaux).
- Branche : `fix/editeur-copie-locale`, creee depuis `main` (`201ebe9`) ; PR non creee (demande explicite requise).
- Dernier commit : voir `git log -1` sur la branche (un fichier ne peut pas citer son propre hash).
- CI : voir l'onglet Actions de la branche (workflows `CI` et `Secret scan`).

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

Sur la branche `test/editeur-caracterisation` (issue #13, PR non creee) : `jsdom` 29.1.1 (version exacte, `npm audit` inchange : 6 vulnerabilites avant et apres),
configuration Vitest a deux projets (`unitaire` = tout l'existant, environnement node ; `editeur` = `tests/portail/editeur/**` en jsdom), doublures de
`$app/forms` et `$app/navigation`, 84 tests (14 + 9 + 13 + 17 + 22 en comportement, 9 « DEFAUT CONNU »). Avant : 72 fichiers, 1447 tests ; apres : 78 fichiers, 1531 tests ; aucun test existant perdu ni modifie.

Sur la branche `fix/editeur-copie-locale` (issue #14, PR non creee) : option B arbitree par le directeur de projet. A l'ouverture, tant qu'une copie locale est
proposee, le report des chronometres dans la fiche est differe ; il se fait juste apres « Reprendre » ou « Abandonner » (`reprendreCopie`, `abandonnerCopie`) ; un chronometre
arrete et deja touche l'emporte sur la duree de la copie (les chronometres sont ecrits a chaque geste, en meme temps que la copie, jamais plus anciens qu'elle). Sans copie, rien ne change :
« Non enregistré » a l'ouverture n'apparait que si une duree locale differe de celle du serveur (`p === dernierPatch`). Tests : 96 (84 + 12), dont 2 « DEFAUT CONNU n°14 » inverses et
`chronometres-copie-locale.test.js`. Reste : issue #27 (un geste pendant que la banniere est affichee reecrit la copie), fige par 2 tests « DEFAUT CONNU n°27 » ; lien avec #18 (c) : les chronometres
locaux sans date peuvent encore ecraser des durees plus recentes du serveur (autre appareil).

## Reste à faire

Issues ouvertes (etiquettes `priorite:*` et `type:*`) ; ordre suggere :
1. #27 geste pendant que la banniere de copie est affichee (apres #14) ; arbitrage a faire : nouvelle saisie sauvegardee a part ou bloquee jusqu'au choix.
2. #15 lot 3 de l'editeur (etats, icones, avis), puis #18 defauts mineurs de l'editeur (le cas c est lie a #14).
3. #16 lot 4 : `/admin/import` aux jetons, puis ajout a `PAGES_THEMEES` en derniere etape ; #17 pages d'erreur et theme.
4. Dettes : #19 triage de `npm audit`, #20 ADR 0010, #21 CSP, #22 test intermittent, #23 navigateurs Firefox et Safari.

## Décisions en attente du directeur de projet

- Regle de protection de `main` sur GitHub (a activer par le directeur de projet ; ne pas la configurer).
- Fusion de la branche `fix/editeur-copie-locale` (issue #14) : verification a l'oeil, relecture et PR a demander.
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
