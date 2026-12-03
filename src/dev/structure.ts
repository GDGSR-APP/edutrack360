/*
 * Structure scolaire FICTIVE de l'environnement de developpement.
 * Rien ici n'est derive de la production : les codes d'unites sont ceux deja
 * versionnes dans le depot (docs/phase7), les matieres et les affectations
 * de periode sont des conventions de DEV, pas des regles metier.
 *
 * Hors du chemin de l'ETL : ce dossier n'importe rien de src/etl.
 */

export type Cycle = "PRIMAIRE" | "COLLEGE" | "LYCEE";
export type PeriodCode = "S1" | "S2";

export interface UnitDef {
  code: string;
  name: string;
  cycle: Cycle;
}

// Les 13 unites ecole-cycle (docs/phase7/dossier-premier-chargement-reel.md).
const VILLES: Array<[string, string, Cycle[]]> = [
  ["BENGUERIR", "Benguerir", ["PRIMAIRE", "COLLEGE", "LYCEE"]],
  ["EL_JADIDA", "El Jadida", ["PRIMAIRE"]],
  ["KHOURIBGA", "Khouribga", ["COLLEGE", "LYCEE"]],
  ["LAAYOUNE", "Laayoune", ["PRIMAIRE"]],
  ["SAFI", "Safi", ["PRIMAIRE", "COLLEGE", "LYCEE"]],
  ["YOUSSOUFIA", "Youssoufia", ["PRIMAIRE", "COLLEGE", "LYCEE"]],
];

export const UNITS: UnitDef[] = VILLES.flatMap(([code, nom, cycles]) =>
  cycles.map((cycle) => ({
    code: `${code}-${cycle}`,
    name: `${nom} - ${cycle.toLowerCase()} (fictif)`,
    cycle,
  }))
);

// Niveaux reels uniquement : ni prescolaire, ni 1AP a 3AP.
export const LEVELS_BY_CYCLE: Record<Cycle, string[]> = {
  PRIMAIRE: ["4AP", "5AP", "6AP"],
  COLLEGE: ["1AC", "2AC", "3AC"],
  LYCEE: ["TC", "1BAC", "2BAC"],
};

export const LEVEL_NAMES: Record<string, string> = {
  "4AP": "4e annee primaire",
  "5AP": "5e annee primaire",
  "6AP": "6e annee primaire",
  "1AC": "1re annee college",
  "2AC": "2e annee college",
  "3AC": "3e annee college",
  TC: "Tronc commun",
  "1BAC": "1re annee baccalaureat",
  "2BAC": "2e annee baccalaureat",
};

// Echelles : primaire sur 10, college et lycee sur 20.
export const SCALE_BY_CYCLE: Record<Cycle, number> = { PRIMAIRE: 10, COLLEGE: 20, LYCEE: 20 };

export const SUBJECT_NAMES: Record<string, string> = {
  ARABE: "Arabe",
  FRANCAIS: "Francais",
  ANGLAIS: "Anglais",
  MATHS: "Mathematiques",
  SCIENCES: "Activite scientifique",
  PHYSIQUE: "Physique-chimie",
  SVT: "Sciences de la vie et de la terre",
  PHILO: "Philosophie",
  HISTGEO: "Histoire-geographie",
  ISLAMIQUE: "Education islamique",
};

export const SUBJECTS_BY_CYCLE: Record<Cycle, string[]> = {
  PRIMAIRE: ["ARABE", "FRANCAIS", "MATHS", "SCIENCES", "HISTGEO", "ISLAMIQUE"],
  COLLEGE: ["ARABE", "FRANCAIS", "ANGLAIS", "MATHS", "PHYSIQUE", "SVT", "HISTGEO", "ISLAMIQUE"],
  LYCEE: ["ARABE", "FRANCAIS", "ANGLAIS", "MATHS", "PHYSIQUE", "SVT", "PHILO", "HISTGEO"],
};

/*
 * Structure d'evaluation par niveau.
 *  - CC1 a CC4 : communes a tous les niveaux.
 *  - EL : 6AP et 3AC seulement.
 *  - ES1, ES2 : 1BAC et 2BAC.
 *  - EXCERT en 1BAC : examen regional, HORS du calcul de la moyenne 1BAC.
 *  - ED : l'enonce ne dit pas a quels niveaux il s'applique -> NON genere,
 *    question ouverte consignee dans docs/dev/generateur-donnees-fictives.md.
 *  - EXCERT hors 1BAC : meme remarque, non genere.
 */
export function evaluationsFor(level: string): string[] {
  const evals = ["CC1", "CC2", "CC3", "CC4"];
  if (level === "6AP" || level === "3AC") evals.push("EL");
  if (level === "1BAC" || level === "2BAC") evals.push("ES1", "ES2");
  if (level === "1BAC") evals.push("EXCERT");
  return evals;
}

export function countsInAverage(level: string, evaluation: string): boolean {
  return !(level === "1BAC" && evaluation === "EXCERT");
}

// Convention de DEV (pas une regle) : a quelle periode se rattache chaque evaluation.
export function periodOf(evaluation: string): PeriodCode {
  return ["CC1", "CC2", "ES1"].includes(evaluation) ? "S1" : "S2";
}

export const PERIODS: Array<{ code: PeriodCode; label: string }> = [
  { code: "S1", label: "Semestre 1" },
  { code: "S2", label: "Semestre 2" },
];
