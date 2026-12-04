# Observation : choix d'implémentation et points non arbitrés (04/12/2026)

Source : `R_f_rentiel_de_m_tier_denseignement_GDGSR_1.docx.docx` (direction générale, 01/12/2026), extrait en données par
`infra/referentiel/extraire-docx.mjs` -> `referentiel-gdgsr-v1.json` -> publié en base (migration 20, versions immuables).
Le calcul (`src/observation/calcul.ts`) lit ce référentiel : aucun poids, seuil, descripteur ni condition n'est codé en dur.
Tout résultat est PROVISOIRE et ne déclenche rien.

## Choix du code que le document ne dit pas (à confirmer)
1. **Arrondi** : « arrondie à une décimale » sans règle de départage. Retenu : moitié supérieure (65,25 -> 65,3), en entiers.
2. **Classe sur le score arrondi** (les bandes du document sont à une décimale).
3. **NO** : un indicateur NO n'est ni « au niveau 1 » ni « sous le niveau 3 » ; il est ignoré par l'étape 1 et les conditions.
4. **Cascade** (section 11) : on part de la classe du score ; condition non remplie -> classe immédiatement inférieure,
   condition re-vérifiée, jusqu'à une condition remplie.
5. **Faits observés** obligatoires au niveau 1 (consigne du directeur de projet).

## Points non arbitrés (non inventés)
- **I4 (et I7) : une seule erreur** : tombe entre les niveaux 1 (« au moins 2 ») et 2 (« aucune »). La règle de cumul la place au niveau 1
  ; I4 critique -> classe D. Démonstration : `i4-une-seule-erreur`.
- **Minimum d'observations annuelles** : 2 (section 10) ou 3 (section 12). Paramètre `observations_annuelles_minimum` laissé NULL.
- **Classe annuelle** : conditions complémentaires non précisées ; seul le score annuel (moyenne) est implémenté.
- **Cascade à 95,5** : un seul indicateur de poids 6 au niveau 1 fait passer de A à C. Démonstration : `cas-95-5`. À confirmer comme intention.
