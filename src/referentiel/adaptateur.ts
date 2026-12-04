/*
 * Adaptateur du referentiel officiel des enseignants.
 *
 * Le format REEL du fichier officiel (matricule, nom, prenom, emploi occupe, discipline, code discipline,
 * site, cycle) n'est pas encore connu a la ligne d'en-tete pres : le directeur de projet la fournira. Le format
 * ci-dessous est donc PROVISOIRE et reste isole ici. Tout le reste du code (fonction SQL
 * load_teacher_referentiel, generateur) ne manipule que `EnseignantReferentiel`, dont les cles sont
 * independantes du format de fichier. Changer de format = reecrire CE fichier, rien d'autre.
 */

/** Forme normalisee, independante du format : ce sont exactement les cles attendues par load_teacher_referentiel. */
export interface EnseignantReferentiel {
  matricule: string;
  nom: string;
  prenom: string;
  emploi: string;
  discipline: string;
  code_discipline: string;
  site: string;
  cycle: string;
}

/** FORMAT PROVISOIRE (CSV, separateur ;). A remplacer par l'en-tete reel de la liste officielle. */
export const ENTETE_PROVISOIRE = ["matricule", "nom", "prenom", "emploi", "discipline", "code_discipline", "site", "cycle"] as const;

export function ecrireProvisoire(lignes: readonly EnseignantReferentiel[]): string {
  const corps = lignes.map((t) => ENTETE_PROVISOIRE.map((k) => t[k]).join(";"));
  return [ENTETE_PROVISOIRE.join(";"), ...corps].join("\r\n") + "\r\n";
}

export interface LectureReferentiel {
  lignes: EnseignantReferentiel[];
  /** numero de ligne du fichier (1 = en-tete) + message ; jamais de valeur devinee */
  erreurs: { ligne: number; message: string }[];
}

export function lireProvisoire(texte: string): LectureReferentiel {
  const sansBom = texte.charCodeAt(0) === 0xfeff ? texte.slice(1) : texte;
  const brutes = sansBom.split(/\r\n|\n/);
  while (brutes.length && brutes[brutes.length - 1].trim() === "") brutes.pop();
  const out: LectureReferentiel = { lignes: [], erreurs: [] };
  if (brutes.length === 0) {
    out.erreurs.push({ ligne: 1, message: "fichier vide" });
    return out;
  }
  if (brutes[0].trim() !== ENTETE_PROVISOIRE.join(";")) {
    out.erreurs.push({ ligne: 1, message: `en-tete inattendu : attendu ${ENTETE_PROVISOIRE.join(";")}` });
    return out; // en-tete different : on ne devine pas le mapping des colonnes
  }
  brutes.slice(1).forEach((l, i) => {
    const n = i + 2;
    if (l.trim() === "") return;
    const c = l.split(";");
    if (c.length !== ENTETE_PROVISOIRE.length) {
      out.erreurs.push({ ligne: n, message: `${ENTETE_PROVISOIRE.length} colonnes attendues, ${c.length} trouvees` });
      return;
    }
    out.lignes.push(Object.fromEntries(ENTETE_PROVISOIRE.map((k, j) => [k, c[j].trim()])) as unknown as EnseignantReferentiel);
  });
  return out;
}
