# Observation : choix d'implémentation et points non arbitrés (04/12/2026)

Source : `R_f_rentiel_de_m_tier_denseignement_GDGSR_1.docx.docx` (direction générale, 01/12/2026), extrait en données par
`infra/referentiel/extraire-docx.mjs` -> `referentiel-gdgsr-v1.json` -> publié en base (migration 20, versions immuables).
Le calcul (`src/observation/calcul.ts`) lit ce référentiel : aucun poids, seuil, descripteur ni condition n'est codé en dur.
Tout résultat est PROVISOIRE et ne déclenche rien.

## Choix du code que le document ne dit pas (à confirmer)
1. **Arrondi** (validé 04/12) : moitié supérieure (65,25 -> 65,3), en ARITHMÉTIQUE EXACTE : numérateur et dénominateur entiers (`arrondirRationnel`), jamais de flottant. Test aux valeurs limites 84,95 / 69,95 / 49,95 (inatteignables avec des poids de somme 100, donc testées sur la fonction d'arrondi) et balayage de 20 000 positionnements contre une vérification BigInt.
2. **Classe sur le score arrondi** (les bandes du document sont à une décimale).
3. **NO** (validé) : un indicateur NO n'est ni « au niveau 1 » ni « sous le niveau 3 » ; il est ignoré par l'étape 1 et les conditions. CONSÉQUENCE CONSIGNÉE, NON CORRIGÉE : les conditions complémentaires portent alors sur moins d'indicateurs (jusqu'à onze), donc sont plus faciles à remplir ; le plafond de deux NO et l'interdiction sur les critiques bornent cette incitation.
4. **Cascade** (section 11) : on part de la classe du score ; condition non remplie -> classe immédiatement inférieure,
   condition re-vérifiée, jusqu'à une condition remplie.
5. **Faits observés** obligatoires au niveau 1 (consigne du directeur de projet).

## Points non arbitrés (non inventés)
- **I4 (et I7) : une seule erreur** : tombe entre les niveaux 1 (« au moins 2 ») et 2 (« aucune »). La règle de cumul la place au niveau 1
  ; I4 critique -> classe D. Démonstration : `i4-une-seule-erreur`.
- **Minimum d'observations annuelles** : 2 (section 10) ou 3 (section 12). Paramètre `observations_annuelles_minimum` laissé NULL.
- **Classe annuelle** : conditions complémentaires non précisées ; seul le score annuel (moyenne) est implémenté.
- **Cascade à 95,5** : un seul indicateur de poids 6 au niveau 1 fait passer de A à C. Démonstration : `cas-95-5`. Tranché le 04/12 : probablement pas l'intention, mais la cascade est la seule lecture cohérente (la lecture littérale donnerait B malgré un indicateur au niveau 1, ce que B interdit) ; la dureté vient du référentiel. Conservé comme pièce de démonstration. Classe annuelle : laissée non implémentée.
