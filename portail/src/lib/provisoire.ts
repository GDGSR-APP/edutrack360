/*
 * Règle 3 d'AGENTS.md : tout résultat calculé est marqué PROVISOIRE jusqu'à validation humaine.
 *
 * Il n'existe AUCUN mécanisme de validation humaine des résultats, et les arbitrages de docs/referentiel/arbitrages-observation.md sont ouverts
 * (« Points non arbitrés »). Le marquage s'affiche donc TOUJOURS. Cette constante unique est le seul endroit à changer le jour où un tel
 * mécanisme existera (avec son ADR) ; aucune logique n'est inventée ici pour faire disparaître le badge.
 */
export const RESULTAT_PROVISOIRE = true;
