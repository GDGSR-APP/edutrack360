# HANDOFF.md - EduTrack360

Passation entre sessions. Mis a jour par l'agent au DERNIER commit de chaque tache. Depot PUBLIC : rien de confidentiel ici.

## Reprise en 5 lignes

1. `main` est au commit `b9b8d54` (PR n° 36 fusionnee) ; portail SvelteKit / Svelte 5 dans `portail/`, modules metier dans `src/`, tests dans `tests/`.
2. Les pages `/`, `/observations` et `/observations/[id]` suivent le theme (clair, sombre, Systeme) ; `/admin/import` et les pages d'erreur restent en clair.
3. `EditeurFiche.svelte` est aux jetons `--et-*` ; ses comportements sont figes par des tests de caracterisation en jsdom (`tests/portail/editeur/`), defauts connus compris.
4. Ordre prevu : fusion de la branche de l'issue #15 (lot 3), puis #27 et #18 ; le defaut n°14 est corrige (PR n° 28), n°27 reste fige par un test « DEFAUT CONNU ».
5. Une tache = une issue = une branche = une PR ; lire `AGENTS.md`, ce fichier, puis l'issue ; rien d'autre.

## Tâche en cours

- Issue : #15 (lot 3 de l'editeur : une icone ET un texte pour chaque etat et avis, `data-etat` stables, etats « session expiree » et « serveur indisponible »).
- Branche : `feat/editeur-lot3-etats`, depuis `main` (`b9b8d54`) ; PR non creee (demande explicite requise).
- Dernier commit : voir `git log -1` sur la branche (un fichier ne peut pas citer son propre hash).
- CI : voir l'onglet Actions de la branche (workflows `CI` et `Secret scan`).
- Verification a l'oeil (clair et sombre) : conforme ; correctifs ensuite (alignement des icones, texte de l'avis « session expiree ») a revoir a l'oeil avant fusion ; textes des deux nouveaux etats toujours provisoires.
- Le defaut n°15 est corrige (son test « DEFAUT CONNU » est devenu un test du comportement corrige) ; extension de perimetre actee sur l'issue : `src/observation/autosave.ts`.

## Fait

Pull requests fusionnees dans `main` :
- n° 4, 7, 8, 9, 10 : identite et themes, en-tete commun, blocs collants (ADR 0009), conteneur de page, theme a chaque navigation.
- n° 11 et 12 : `EditeurFiche` aux jetons (lot 2) ; `/observations/[id]` themee (lot 5a). Lot T : tests et garde-fous du portail.
- n° 24 : processus des agents (AGENTS.md, HANDOFF.md, modeles GitHub, issues #13 a #23).
- n° 26 : tests de caracterisation de l'editeur (issue #13), projets Vitest `unitaire` et `editeur`.
- n° 28 : defaut n°14 : la copie locale proposee n'est plus ecrasee a l'ouverture.
- n° 33, 35, 36 : triage de `npm audit` (issue #19), controle d'`unzipper-esm` (#30 : non touche), mise a jour du verrouillage racine (#31).

## Reste à faire

Issues ouvertes (etiquettes `priorite:*` et `type:*`) ; ordre suggere :
1. #15 : fusion apres la verification a l'oeil. #27 geste pendant que la banniere de copie est affichee ; arbitrage a faire : nouvelle saisie sauvegardee a part ou bloquee jusqu'au choix.
2. #18 defauts mineurs de l'editeur (le cas c est lie a #14).
3. #16 lot 4 : `/admin/import` aux jetons, puis ajout a `PAGES_THEMEES` en derniere etape ; #17 pages d'erreur et theme.
4. Dettes : #30 (fermeture a decider), #34 durcir la lecture des archives xlsx, #32 `node-pg-migrate` 9.0.1 (basse ; autorisation ecrite et un seul changement de production par jour), #20 ADR 0010, #21 CSP, #22 test intermittent, #29 CI : port 55434 deja utilise, #23 navigateurs Firefox et Safari, #25 regle des sessions forgees.

## Décisions en attente du directeur de projet

- Regle de protection de `main` sur GitHub (a activer par le directeur de projet ; ne pas la configurer).
- Issue #19 : triage fait ; rien a corriger pour `exceljs`, `unzipper` 0.10 et `uuid` (dependances de developpement, risque accepte).
- Textes des etats « session expiree » et « serveur indisponible » : provisoires, a juger a l'ecran (issue #15).
- Matrice des roles non signee : la table `VISIBILITE` des modules d'accueil reste PROVISOIRE.
- Role `admin_fonctionnel_central` : arbitrage en attente sur l'acces aux fiches (ADR 0008).
- ADR 0010 : chiffres des exigences non fonctionnelles (utilisateurs, pointes, temps de reponse, RPO/RTO) a renseigner.

## Pièges et interdits

- Jamais de donnee reelle, de secret ni de contenu de gouvernance dans le depot, les issues ou les PR.
- Session forgee : uniquement sur le portail de developpement, compte fictif, apres annonce ET accord explicite du directeur de projet pour
  chaque usage (`docs/dev/regle-sessions-forgees.md`) ; jamais en production ; ne jamais lire ni afficher le secret de session.
- `EditeurFiche` : l'enveloppe collante, la limite de 25vh et les avis hors zone a defilement sont verrouilles par des tests ; ne pas les toucher sans issue.
- Chaque avis porte une icone ET un texte et un `data-etat` ; seules des couleurs en jetons existants ; contrastes testes dans les deux themes (`tests/portail/editeur-jetons.test.js`).
- Tests de l'editeur : `npx vitest run --project editeur` (jsdom). Chaque fichier porte `// @vitest-environment jsdom` ; ne pas mettre jsdom dans le projet `unitaire`.
  Les doublures (`tests/portail/editeur/doublures/`) remplacent `$app/forms`, `$app/navigation` et `$app/paths` (alias du seul projet `editeur`). Le projet `editeur` a besoin
  du plugin Svelte du portail (`npm ci --prefix portail`).
- Un test « DEFAUT CONNU n°X » decrit le comportement ACTUEL ; le commentaire « A LA CORRECTION » indique l'assertion a inverser. Ne pas l'affaiblir : le reecrire.
- `fileParallelism: false` est pose a la racine ET dans chaque projet ; l'ordre des fichiers varie d'un lancement a l'autre : ne jamais en dependre.
- CI : les tests de l'editeur tournent dans le job `portail-csrf-production` (Node 24 seulement) ; la matrice Node 22.14.0 ne lance que `tests/deny tests/auth`.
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
