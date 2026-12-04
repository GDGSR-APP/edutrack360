/*
 * Description du canevas d'affectations cote LECTURE (production). Copie volontaire de ce que le generateur de dev
 * (src/dev/affectations.ts) ecrit : la production n'importe jamais le dev. Un test (tests/import) verifie que les
 * deux ne derivent pas.
 */
export const COLONNES = [
  "annee_scolaire", "code_etablissement", "matricule_enseignant", "nom", "prenom",
  "discipline", "niveau", "code_classe", "date_debut", "date_fin",
] as const;

/** Les trois lignes d'exemple du canevas, telles quelles (dates en AAAA-MM-JJ, vide = ""). */
export const EXEMPLES: readonly (readonly string[])[] = [
  ["2026-2027", "ECOLE LAAYOUNE_PRIMAIRE", "X000001", "EXEMPLE", "Enseignant 1", "Francais", "6AP", "6AP-A", "2026-09-07", ""],
  ["2026-2027", "ECOLE LAAYOUNE_PRIMAIRE", "X000001", "EXEMPLE", "Enseignant 1", "Francais", "6AP", "6AP-B", "2026-09-07", ""],
  ["2026-2027", "ECOLE LAAYOUNE_PRIMAIRE", "X000002", "EXEMPLE", "Enseignant 2", "Mathematiques", "5AP", "5AP-A", "2026-09-07", "2027-01-30"],
];

/** Nombre maximal de lignes de l'onglet lues (aligne sur la limite de la fonction SQL d'analyse). */
export const MAX_LIGNES = 20_000;
/** L'en-tete est cherche dans les premieres lignes seulement. */
export const LIGNES_RECHERCHE_ENTETE = 50;
