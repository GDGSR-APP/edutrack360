# ADR 0009 - En-tete et structure commune dans le layout racine, page d'erreur commune

**Statut** : Propose (a passer a Accepte par le directeur de projet). Complete l'ADR 0008 (base de style, themes, accueil par modules) ;
ses decisions restent en vigueur.

## Contexte

Chaque page posait son propre `<main>`, son propre lien d'evitement et, selon les cas, son propre `EnTete` : l'accueil et `/observations` le posaient,
`/observations/[id]` et `/admin/import` non (pas de deconnexion ni de menu de theme sur ces ecrans). Une page d'erreur n'existait pas : une
erreur 403 ou 404 affichait la page par defaut de SvelteKit, sans en-tete, sans lien de retour, sans le vocabulaire du portail.

## Decision

1. **L'en-tete est pose par le layout racine** (`portail/src/routes/+layout.svelte`) des qu'une session existe, avec les donnees DEJA fournies par
   `+layout.server.ts` (aucune donnee de plus n'est exposee). La page `/` n'est PAS scindee : la connexion (sans session) garde son panneau de marque
   et son menu de theme ; elle ne recoit pas `EnTete`.
2. **Un seul `<main id="contenu">` et un seul lien d'evitement**, poses par le layout. Les pages ne fournissent que leur `<h1>` et leur contenu ; elles
   n'ecrivent jamais `<main>` ni n'importent `EnTete`. Un `<main>` imbrique est invalide : une page qui avait son `<main>` passe a un `<div>`
   de meme classe. Un test d'analyse statique l'impose (aucun `<main` ni `EnTete` hors du layout racine).
3. **Les gardes de session et de role restent dans chaque `load` et chaque action.** Raison : une action de formulaire (`POST`) ne passe pas par le
   `load` du layout, un garde place dans le seul layout ne la couvrirait pas. Le layout n'est jamais une frontiere de securite.
4. **`portail/src/routes/+error.svelte` est la page d'erreur commune** : un `<h1>`, un message, un lien « Retour a l'accueil », ni trace ni detail
   technique (le `message` de l'erreur n'est jamais affiche). Textes imposes :
   - 403 : « Vous n'avez pas accès à cette page. »
   - 404 : « Cette page est introuvable, ou vous n'y avez pas accès. » La formulation NE distingue PAS « introuvable » de « refuse » : le portail
     cache volontairement cette difference (une fiche hors perimetre est indiscernable d'une fiche inexistante).
   - autre statut : « Une erreur est survenue. Réessayez ; si le problème continue, contactez la DSI. »
5. **L'en-tete n'est pas collant** (ni `position: sticky` ni `fixed`) : les blocs collants de `EditeurFiche` supposent le haut de la page.

## Consequences

- `/observations/[id]` et `/admin/import` recoivent l'en-tete, la deconnexion et le menu de theme sans autre changement de leur contenu.
- `portail/src/error.html` est la page de secours quand le `load` du layout racine lui-meme echoue (`+error.svelte` vit DANS le layout et ne peut
  alors pas servir) : en francais, elle n'affiche que le statut (jamais le message d'erreur), et elle est volontairement SANS style, SANS script et
  SANS ressource externe, car ce cas peut survenir avant tout chargement de feuille de style et doit rester lisible et compatible avec une future CSP stricte.
  Un test refuse `<style`, `style=`, `<script`, `http` et `%sveltekit.error.message%` dans ce fichier.
- Le garde de session du layout n'est qu'un confort d'affichage de l'en-tete, jamais un controle d'acces.
- Les pages deja migrees gardent leur theme ; une page entre dans `PAGES_THEMEES` quand elle est migree (ADR 0008).
