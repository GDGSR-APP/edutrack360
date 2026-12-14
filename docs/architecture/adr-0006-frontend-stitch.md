# ADR 0006 - Front-end : jetons du design system Stitch, sans Tailwind, sans Carbon, sans ressource externe

**Statut** : Accepte (decision du directeur de projet, 10/12/2026).

## Contexte

Le portail est en SvelteKit 3 / Svelte 5, sans bibliotheque de composants ni framework CSS. Les maquettes Stitch
(83 ecrans) et leur design system sont disponibles en export HTML. Chaque fichier exporte charge `cdn.tailwindcss.com`
et Google Fonts : aucun n'est integrable tel quel. Une bibliotheque alternative (Carbon, `carbon-components-svelte`) a
ete essayee sur une copie.

## Decision

1. Les ecrans Stitch sont une **reference visuelle**, jamais du code a integrer.
2. Le style repose sur des **variables CSS** (`--et-*`) issues du design system Stitch : couleurs (theme clair
   uniquement en v1), espacements, rayons, tailles de zones tactiles, pile de polices.
3. **Pas de Tailwind.**
4. **Pas de Carbon.** Motifs constates a l'essai : 78 declarations `@font-face` vers un CDN externe a retirer par
   plugin, script de telemetrie a l'installation (a couper avec `--ignore-scripts`), 747 Ko de CSS avant optimisation,
   et un second systeme de design a maintenir en parallele de Stitch.
5. Composants Svelte maison, petits et testables.
6. **Aucune ressource externe au chargement** : polices auto-hebergees (`@fontsource/schibsted-grotesk`,
   `@fontsource/pt-sans`, `@fontsource/source-code-pro`, licence OFL), aucun CDN, aucune police ou script distant.
7. Accessibilite : zones tactiles de 44 px minimum (48 a 64 px en saisie en classe) ; la couleur seule ne porte jamais
   une information ; le gris de bordure `outline-variant` (contraste 1,7:1) ne delimite jamais un controle interactif.

## Consequences

- Ajouter une **CSP** dans `hooks.server.ts` (les en-tetes actuels n'en envoient pas) : `default-src 'self'`.
- Test automatise : aucune URL `http(s)://` externe dans le CSS et le HTML produits par le build.
- Les ecrans a refaire ou a sortir de la v1 sont suivis hors de ce depot.
