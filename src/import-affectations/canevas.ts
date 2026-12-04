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

/**
 * Nombre maximal de lignes de DONNEES d'un import. AUTORITE : la fonction SQL analyze_assignment_import
 * (migration 20261204000019, `jsonb_array_length(p_rows) > 20000`) ; cette constante en est le miroir, pour refuser
 * le fichier AVANT l'envoi a la base avec un message clair. Un test (tests/import/analyseur.test.js) lit la migration
 * et echoue si les deux valeurs divergent.
 */
export const MAX_LIGNES = 20_000;
/**
 * Plafond de lignes de l'ONGLET lues par le worker : les lignes de donnees plus le haut du canevas (titre, consigne,
 * en-tete, aide, exemples) et des lignes vides intercalees. Garde-fou memoire seulement : la limite metier est MAX_LIGNES,
 * appliquee par l'analyseur sur les lignes de donnees.
 */
export const MAX_LIGNES_ONGLET = MAX_LIGNES + 1_000;
/** L'en-tete est cherche dans les premieres lignes seulement. */
export const LIGNES_RECHERCHE_ENTETE = 50;
