# ADR 0005 - Perimetre par niveau : absences et discipline de 1AP a 2BAC, performance de 4AP a 2BAC

**Statut** : Propose (decision du directeur de projet, 11-12/12/2026). Le point 4 de la decision (aucun indicateur
individuel derive pour 1AP-3AP) attend sa confirmation ecrite.

## Contexte

Le module B (absences, discipline) concerne tous les niveaux, de la 1AP a la 2BAC. Les modules de performance (notes,
signal d'accompagnement, "eleves a surveiller") ne concernent que 4AP a 2BAC. Les referentiels actuels ne contiennent
que 4AP a 2BAC (trois niveaux par cycle) : ils ne savent pas representer 1AP-3AP.

## Decision

1. **Absences et discipline** sont stockees et exploitees pour 1AP a 2BAC.
2. **Notes, analyse de performance, signal d'accompagnement et liste "eleves a surveiller"** : 4AP a 2BAC uniquement.
3. **Messages aux parents** : prevus pour 1AP a 2BAC, selon les regles d'envoi du module B. L'envoi reel est hors
   perimetre v1 (simulation).
4. **1AP a 3AP** : seuls des **taux agreges** (taux d'absence, taux de discipline) sont calcules. Aucun indicateur
   derive individuel, aucun signal, aucune qualification d'un enfant. Les taux portant sur un effectif trop faible sont
   masques (ecran "effectif trop faible"). Le seuil de masquage n'est pas fixe par cet ADR.
5. Le referentiel des niveaux porte un indicateur explicite `suivi_performance` (vrai pour 4AP-2BAC, faux pour 1AP-3AP).
   Le code ne deduit jamais ce perimetre d'un nom de niveau ecrit en dur.

## Justification

On ne qualifie pas un enfant sur les trois premieres annees du primaire. Stocker l'absence et la discipline sert le
suivi et la communication avec la famille ; en tirer un indicateur individuel serait une qualification.

## Consequences

- Migration : ajouter 1AP, 2AP, 3AP au referentiel des niveaux, avec `suivi_performance = false`.
- Les requetes, vues et ecrans des modules C et signal filtrent sur `suivi_performance`.
- Test obligatoire : pour un niveau a `suivi_performance = false`, aucune vue ni fonction n'expose de valeur par eleve
  derivee des absences ou de la discipline, hors donnees brutes du module B.
- Le perimetre indique "X unites sur 13" reste affiche sur tout resultat calcule (regle du projet).

## Non decide

Seuil de masquage des petits effectifs ; politique de conservation des donnees des mineurs de 1AP-3AP.
