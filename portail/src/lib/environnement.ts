/*
 * Badge d'environnement de l'en-tete (ADR 0008). Alimente par la variable d'environnement EXISTANTE NODE_ENV, jamais ecrit en dur dans une page.
 * Aucun badge en production : seules les valeurs EXPLICITES `development` et `test` en affichent un. Une variable absente ou inconnue
 * (cas d'un `node build` lance sans NODE_ENV) ne donne PAS de badge : un faux « Developpement » en production serait pire que son absence.
 */
export function environnementAffiche(nodeEnv: string | undefined): string | null {
  if (nodeEnv === "development") return "Développement";
  if (nodeEnv === "test") return "Test";
  return null;
}

/** « Donnees fictives en developpement. » (page de connexion) : seulement quand NODE_ENV vaut explicitement `development`. */
export function donneesFictivesAnnoncees(nodeEnv: string | undefined): boolean {
  return nodeEnv === "development";
}
