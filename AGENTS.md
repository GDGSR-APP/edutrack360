# AGENTS.md - EduTrack360

Instructions pour tout agent de code (Claude Code, OpenCode, autres). Court a dessein : le detail est dans `docs/`.
Ce depot est public : ne jamais y ecrire de donnee reelle, de secret, ni de contenu de gouvernance interne.

## Quatre regles non negociables

1. Tout resultat calcule affiche son perimetre : **"X unites sur 13"**.
2. Vocabulaire : **"eleves a surveiller"**. Jamais "a risque".
3. Tout resultat calcule est marque **PROVISOIRE** jusqu'a validation humaine.
4. Les etats d'erreur, de rejet et de vide sont aussi soignes que l'etat nominal.

Accessibilite : une cinquieme exigence, traitee comme une regle (zones tactiles, contrastes, aria, pas de couleur seule).

## Donnees

- Aucune donnee reelle accessible aux agents : ni production, ni staging non masque.
- Fichiers d'exemple : fictifs ou masques (`docs/dev/generateur-donnees-fictives.md`).
- Aucun nom, code massar ou telephone dans les journaux, les tests, les captures ou les messages d'erreur.

## Front-end (ADR 0006)

SvelteKit / Svelte 5. Pas de Tailwind, pas de Carbon, aucune ressource externe (CDN, police distante).
Style par variables `--et-*`, dont les valeurs suivent la palette du logo GDGSR (ADR 0007) ; l'orange du logo est decoratif seulement, jamais un texte, un controle ou un etat ; polices auto-hebergees. Les exports Stitch sont une reference visuelle, pas du code.

- Base commune : `portail/src/lib/styles/base.css`, charge une fois par le layout apres `tokens.css` ; pas de style global ailleurs (ADR 0008).
- Deux themes (clair, sombre, « Systeme » par defaut) : cookie `et-theme` pose cote serveur par POST `/theme`, sans JavaScript ni script en ligne, via un menu d'icone (`MenuTheme.svelte`, `popover` natif) ; pas d'icone de langue tant qu'aucune traduction n'existe ; une route entre dans `PAGES_THEMEES` une fois migree (ADR 0008).
- Accueil par registre de modules (`portail/src/lib/modules.ts`) : visibilite par role filtree dans `load`, table `VISIBILITE` PROVISOIRE (matrice des roles non signee), jamais de masquage par CSS (ADR 0008).
- Structure commune (ADR 0009) : le layout racine pose l'en-tete (des qu'une session existe, non collant), UN lien d'evitement et UN `<main id="contenu">` ; une page ne pose jamais `<main>` ni `EnTete`, elle fournit son `<h1>` et son contenu ; les gardes de session et de role restent dans chaque `load` et chaque action (une action ne passe pas par le `load` du layout) ; erreurs par `+error.svelte` (le 404 ne distingue pas refuse et introuvable).
- Page de connexion : slogan « Mieux suivre pour mieux accompagner. » ; badge d'environnement via `NODE_ENV`, jamais en production (ADR 0008).

- Tout resultat calcule affiche porte le composant `Provisoire` (`portail/src/lib/Provisoire.svelte`) a cote de la valeur ; `RESULTAT_PROVISOIRE` reste vrai tant qu'aucune validation humaine n'existe.

## Perimetre par niveau (ADR 0005)

Absences et discipline : 1AP a 2BAC. Notes, performance, signal, "eleves a surveiller" : 4AP a 2BAC.
Pour 1AP-3AP : taux agreges uniquement, aucun indicateur individuel. Ne jamais ecrire un niveau en dur : lire
l'indicateur `suivi_performance` du referentiel.

## Donnees entrantes

Absences : import de fichiers Koolskools, pas de saisie dans EduTrack360 (`docs/specs/import-koolskools.md`).

## Base de donnees et securite

Decisions de reference : `docs/architecture/adr-0001` a `adr-0006`. Un role par besoin, pas de BYPASSRLS sans ADR.
Ne pas elargir un role existant pour un nouvel usage. Toute migration est accompagnee de ses tests.

## Methode

- Une decision d'architecture nouvelle = un nouvel ADR, pas une modification silencieuse d'un ADR accepte.
- En cas de doute entre deux lectures d'une exigence, poser la question plutot que choisir.
- Dire explicitement ce qui n'a pas ete execute ou verifie.
- Acces GitHub : lancer `gh auth status` avant tout push ; si le compte actif n'est pas GDGSR-APP, s'arreter et le dire (le changement de compte est fait par l'humain).
- En cas de 403 au push : s'arreter et demander. Ne jamais lire, extraire ni utiliser le jeton d'un autre compte, meme une seule fois.
- Tout rapport d'agent dit explicitement : branche poussee (oui/non), dernier commit, CI (lancee, resultat).
