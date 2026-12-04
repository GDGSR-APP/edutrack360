/*
 * NEUTRALISATION A L'EXPORT (decision du directeur de projet, 04/12/2026) : les formules des classeurs recus ne
 * sont jamais evaluees (valeur en cache lue telle quelle) ; le danger reel est a la SORTIE, quand un texte saisi
 * par un directeur est reecrit dans un CSV ou un classeur qu'un tableur ouvrira (injection de formule).
 * Tout texte commencant par =, +, - ou @ recoit une apostrophe en tete (le tableur l'affiche comme du texte).
 * Extension minimale par rapport a la consigne, issue des recommandations OWASP : tabulation et retour chariot en
 * tete (ils servent a decaler une formule), et les blancs/caracteres invisibles AVANT le signe (un tableur peut les
 * ignorer). A TRAVERSER OBLIGATOIREMENT par tout export (CSV, XLSX, rapport telechargeable) : aucun n'existe encore.
 */

const DECLENCHEUR = /^[\s ​‌‍⁠﻿]*[=+\-@]|^[\t\r]/;

/** Texte -> texte neutralise ; tout autre type (nombre, date, null, booleen) est rendu tel quel. */
export function neutraliserCellule<T>(valeur: T): T | string {
  if (typeof valeur !== "string") return valeur;
  return DECLENCHEUR.test(valeur) ? `'${valeur}` : valeur;
}

export function neutraliserLigne(ligne: readonly unknown[]): unknown[] {
  return ligne.map((c) => neutraliserCellule(c));
}

/** CSV (separateur ; par defaut, guillemets doubles) avec neutralisation de chaque cellule texte. */
export function versCsvNeutralise(lignes: readonly (readonly unknown[])[], separateur = ";"): string {
  const cellule = (c: unknown): string => {
    const v = neutraliserCellule(c);
    const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
    return /[";\r\n]/.test(s) || s.includes(separateur) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return lignes.map((l) => l.map(cellule).join(separateur)).join("\r\n") + "\r\n";
}
