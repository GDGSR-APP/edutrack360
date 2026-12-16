# ADR 0007 - Jetons visuels v2 : palette du logo GDGSR, memes noms de variables

**Statut** : Accepte (decision du directeur de projet, 16/12/2026). Remplace le point 2 de l'ADR 0006 (valeurs des jetons) ;
tous les autres points de l'ADR 0006 restent en vigueur (pas de Tailwind, pas de Carbon, aucune ressource externe,
composants Svelte maison, accessibilite).

## Contexte

Les jetons issus du design system Stitch (ADR 0006) donnent un rendu juge trop classique. Le logo du groupe fixe deux couleurs :
un bleu `#18479E` et un orange `#F9971F` (valeurs mesurees sur le fichier du logo).

## Decision

1. Les valeurs des jetons `--et-*` derivent du logo. **Les noms ne changent pas** : le remplacement de `tokens.css` ne demande
   aucune modification de composant. Trois jetons s'ajoutent : `--et-accent`, `--et-accent-text`, `--et-shadow-card`,
   `--et-gradient-primary`.
2. **L'orange du logo est decoratif seulement** (filet de l'en-tete). Son contraste sur blanc est de 2,2:1 : il ne porte jamais un
   texte, un controle, un contour de champ ni un etat. Un texte orange utilise `--et-accent-text` (`#9A4F00`, 5,6:1).
3. **PROVISOIRE et les alertes gardent leur teinte d'ambre** (`--et-warning*`), distincte de l'orange de marque : un resultat
   provisoire ne doit jamais etre confondu avec un element de decor.
4. Formes : rayons de 10 px (champs, boutons) et 16 px (cartes), ombre douce sur les cartes, bouton principal en degrade du bleu
   du logo vers un bleu profond. Aucune valeur de couleur ou de dimension en dur dans les composants.
5. Contrastes minimaux, mesures sur les paires reelles et verifies par un test automatise lisant `tokens.css` : texte 4,5:1,
   elements non textuels 3:1. Le gris `--et-outline-variant` ne delimite jamais un controle interactif.
6. Le logo est servi localement par le portail (fichier du depot, aucune ressource externe), avec un en-tete reutilisable.

## Consequences

- Une seule page (`/observations`) est restylee pour l'instant ; les autres pages le seront ensuite, sans changer les noms.
- Le test « aucune ressource externe » (ADR 0006) continue de s'appliquer au logo et au CSS produits.

## Non decide

Theme sombre ; harmonisation des autres pages ; usage du logo en version blanche sur fond bleu.
