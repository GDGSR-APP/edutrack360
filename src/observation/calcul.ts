/*
 * MOTEUR DE CALCUL de l'observation (referentiel GDGSR, sections 7, 10 et 11). Fonction PURE : le referentiel (indicateurs,
 * poids, criticite, classes, seuils, parametres) est une DONNEE passee en argument, lue en base (versionnee) ; aucune valeur du
 * referentiel n'est codee ici. Le resultat est TOUJOURS provisoire (`provisoire: true`) : aucune suite n'en decoule.
 *
 * Choix d'implementation NON ecrits dans le referentiel, a confirmer (voir docs/referentiel/arbitrages-observation.md) :
 *   - arrondi a la decimale : MOITIE SUPERIEURE (x,25 -> x,3). Le document dit « arrondie a une decimale » sans precision ;
 *     le calcul est fait en entiers (aucune erreur de virgule flottante) ;
 *   - la classe est cherchee sur le score ARRONDI (les bandes du document, « 70 a 84,9 », sont a une decimale) ;
 *   - un indicateur NO n'est pas « en dessous du niveau 3 » ni « au niveau 1 » : il est ignore par les conditions et par
 *     l'etape 1 ;
 *   - la cascade de la section 11 est lue ainsi (decision du directeur de projet) : on part de la classe du score ; si sa
 *     condition complementaire n'est pas remplie, on descend d'UNE classe et on RE-VERIFIE la condition de celle-ci, jusqu'a
 *     une condition remplie (D n'en a pas).
 */

import { intituleIndicateur } from "./libelles";

export type Niveau = 1 | 2 | 3 | 4;
export type Valeur = Niveau | "NO";
export type Positionnement = Record<string, Valeur | undefined>;
export type FaitsObserves = Record<string, string | undefined>;

export interface IndicateurRef {
  code: string;
  domaine: string;
  libelle: string;
  poids: number;
  critique: boolean;
  position: number;
  definition?: string | null;
  mode_mesure?: string | null;
  descripteurs?: Record<string, string>;
  illustrations?: Record<string, string>;
}
export interface DomaineRef {
  code: string;
  libelle: string;
  poids: number;
  position: number;
}
export interface NiveauRef {
  niveau: number;
  libelle: string;
  points: number;
  seuil_exigence: boolean;
}
export interface ClasseRef {
  code: string;
  libelle: string;
  /** score minimum (sur 100) de la classe */
  score_min: number;
  /** condition complementaire : aucun indicateur observe en dessous de ce niveau (null = sans objet) */
  niveau_min: number | null;
  /** condition complementaire : au plus N indicateurs NON critiques au niveau 1 (null = sans objet) */
  max_niveau1_non_critiques: number | null;
  position: number;
}
export interface ParametresRef {
  max_no: number;
  critique_niveau1_bloquant: boolean;
  nb_niveau1_bloquant: number;
  decimales: number;
  observations_annuelles_minimum: number | null;
}
export interface Referentiel {
  version: { code: string; libelle?: string; date_effet?: string | null; source?: string; document_sha256?: string };
  niveaux: NiveauRef[];
  domaines: DomaineRef[];
  indicateurs: IndicateurRef[];
  classes: ClasseRef[];
  parametres: ParametresRef;
}

export type CodeErreur =
  | "indicateur_manquant"
  | "indicateur_inconnu"
  | "niveau_invalide"
  | "no_interdit_sur_critique"
  | "trop_de_no"
  | "faits_observes_requis";
export interface ErreurObservation {
  code: CodeErreur;
  indicateur?: string;
  message: string;
}

/** Observation refusee : jamais enregistree, jamais calculee. */
export class ObservationInvalide extends Error {
  constructor(public readonly erreurs: ErreurObservation[]) {
    super(erreurs.map((e) => e.message).join(" ; "));
    this.name = "ObservationInvalide";
  }
}

const estNiveau = (v: unknown): v is Niveau => v === 1 || v === 2 || v === 3 || v === 4;

/**
 * Regles de saisie. `faits` : si fourni, un fait observe non vide est exige pour tout indicateur au niveau 1 (section 14 :
 * « faits observes (preuves) » ; consigne du directeur de projet). Le calcul seul (evaluer) n'exige pas les faits.
 */
export function verifier(ref: Referentiel, pos: Positionnement, faits?: FaitsObserves): ErreurObservation[] {
  const erreurs: ErreurObservation[] = [];
  const connus = new Set(ref.indicateurs.map((i) => i.code));
  for (const code of Object.keys(pos)) {
    if (!connus.has(code)) erreurs.push({ code: "indicateur_inconnu", indicateur: code, message: `indicateur inconnu : ${code}` });
  }
  let nbNo = 0;
  for (const i of ref.indicateurs) {
    const v = pos[i.code];
    if (v === undefined) {
      erreurs.push({ code: "indicateur_manquant", indicateur: i.code, message: `${intituleIndicateur(ref, i.code)} : niveau (1 à 4) ou NO requis` });
    } else if (v === "NO") {
      nbNo++;
      if (i.critique) {
        erreurs.push({ code: "no_interdit_sur_critique", indicateur: i.code, message: `${intituleIndicateur(ref, i.code)} est un indicateur critique : NO interdit, une nouvelle observation est à programmer` });
      }
    } else if (!estNiveau(v)) {
      erreurs.push({ code: "niveau_invalide", indicateur: i.code, message: `${intituleIndicateur(ref, i.code)} : niveau invalide (${String(v)})` });
    } else if (v === 1 && faits && !(faits[i.code] ?? "").trim()) {
      erreurs.push({ code: "faits_observes_requis", indicateur: i.code, message: `${intituleIndicateur(ref, i.code)} : les faits observés sont obligatoires au niveau 1` });
    }
  }
  if (nbNo > ref.parametres.max_no) {
    erreurs.push({ code: "trop_de_no", message: `${nbNo} indicateurs NO : au plus ${ref.parametres.max_no} ; au-delà, nouvelle observation` });
  }
  return erreurs;
}

export interface LigneDetail {
  code: string;
  poids: number;
  critique: boolean;
  niveau: Valeur;
  /** poids x niveau / 4 ; null pour un indicateur NO */
  points: number | null;
}
export interface EtapeCascade {
  classe: string;
  conditions: { libelle: string; remplie: boolean }[];
  retenue: boolean;
}
export interface Evaluation {
  /** TOUJOURS vrai : aucune suite n'est declenchee par ce resultat */
  provisoire: true;
  versionReferentiel: string;
  score: number;
  scoreDixiemes: number;
  classe: string;
  /** classe que donnerait le seul score, avant conditions */
  classeParScore: string;
  conditionBloquante: { declenchee: boolean; critiquesNiveau1: string[]; nombreNiveau1: number; raisons: string[] };
  nonObserves: string[];
  detail: { lignes: LigneDetail[]; sommePoidsObserves: number; sommePoidsNiveaux: number; pointsBruts: number; formule: string };
  cascade: EtapeCascade[];
}

const pow10 = (d: number) => 10 ** d;

/**
 * Arrondi EXACT, moitie superieure, du rationnel num/den (entiers >= 0) a `d` decimales : renvoie l'entier round(num x 10^d / den).
 * Aucun flottant n'intervient : 84,95 est exactement 1699/20 et donne 85,0 ; jamais 84,9499999.
 */
export function arrondirRationnel(num: number, den: number, d: number): number {
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num < 0 || den <= 0) throw new Error("rationnel invalide");
  const echelle = pow10(d);
  if (!Number.isSafeInteger(2 * num * echelle + den)) throw new Error("rationnel hors limites");
  return Math.floor((2 * num * echelle + den) / (2 * den));
}

/** Score = 25 x Σ(poids x niveau) / Σ(poids observes), a `d` decimales (sans NO : Σ poids = 100, soit Σ(poids x niveau) / 4). */
function scoreEnEntiers(sommePoidsNiveaux: number, sommePoidsObserves: number, d: number): number {
  return arrondirRationnel(25 * sommePoidsNiveaux, sommePoidsObserves, d);
}

export function evaluer(ref: Referentiel, pos: Positionnement): Evaluation {
  const erreurs = verifier(ref, pos);
  if (erreurs.length) throw new ObservationInvalide(erreurs);
  const d = ref.parametres.decimales;
  const echelle = pow10(d);

  const lignes: LigneDetail[] = ref.indicateurs
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((i) => {
      const v = pos[i.code] as Valeur;
      return { code: i.code, poids: i.poids, critique: i.critique, niveau: v, points: v === "NO" ? null : (i.poids * v) / 4 };
    });
  const observes = lignes.filter((l) => l.niveau !== "NO") as (LigneDetail & { niveau: Niveau })[];
  const sommePoidsObserves = observes.reduce((s, l) => s + l.poids, 0);
  const sommePoidsNiveaux = observes.reduce((s, l) => s + l.poids * l.niveau, 0);
  const scoreDixiemes = scoreEnEntiers(sommePoidsNiveaux, sommePoidsObserves, d);
  const nonObserves = lignes.filter((l) => l.niveau === "NO").map((l) => l.code);

  // Etape 1 : conditions bloquantes
  const critiquesNiveau1 = observes.filter((l) => l.critique && l.niveau === 1).map((l) => l.code);
  const nombreNiveau1 = observes.filter((l) => l.niveau === 1).length;
  const raisons: string[] = [];
  if (ref.parametres.critique_niveau1_bloquant && critiquesNiveau1.length) raisons.push(`indicateur critique au niveau 1 : ${critiquesNiveau1.join(", ")}`);
  if (nombreNiveau1 >= ref.parametres.nb_niveau1_bloquant) raisons.push(`${nombreNiveau1} indicateurs au niveau 1 (seuil : ${ref.parametres.nb_niveau1_bloquant})`);
  const bloquee = raisons.length > 0;

  // Etape 2 : classe par le score, puis cascade vers la classe inferieure tant qu'une condition complementaire echoue
  const classes = ref.classes.slice().sort((a, b) => a.position - b.position);
  const derniere = classes[classes.length - 1];
  const parScore = classes.find((c) => scoreDixiemes >= Math.round(c.score_min * echelle)) ?? derniere;
  const cascade: EtapeCascade[] = [];
  let classe = derniere;
  if (!bloquee) {
    for (let k = classes.indexOf(parScore); k < classes.length; k++) {
      const c = classes[k];
      const conditions: EtapeCascade["conditions"] = [];
      if (c.niveau_min !== null) {
        const dessous = observes.filter((l) => l.niveau < (c.niveau_min as number)).map((l) => l.code);
        conditions.push({ libelle: `aucun indicateur en dessous du niveau ${c.niveau_min}${dessous.length ? ` (${dessous.join(", ")})` : ""}`, remplie: dessous.length === 0 });
      }
      if (c.max_niveau1_non_critiques !== null) {
        const n = observes.filter((l) => !l.critique && l.niveau === 1).length;
        conditions.push({ libelle: `au plus ${c.max_niveau1_non_critiques} indicateurs non critiques au niveau 1 (${n})`, remplie: n <= c.max_niveau1_non_critiques });
      }
      const ok = conditions.every((x) => x.remplie);
      cascade.push({ classe: c.code, conditions, retenue: ok });
      if (ok) {
        classe = c;
        break;
      }
    }
  }

  const pointsBruts = observes.reduce((s, l) => s + (l.points as number), 0);
  const formule = nonObserves.length
    ? `Σ(poids × niveau) ÷ (4 × Σ poids observés) × 100 = ${sommePoidsNiveaux} ÷ (4 × ${sommePoidsObserves}) × 100`
    : `Σ(poids × niveau ÷ 4) = ${sommePoidsNiveaux} ÷ 4`;
  return {
    provisoire: true,
    versionReferentiel: ref.version.code,
    score: scoreDixiemes / echelle,
    scoreDixiemes,
    classe: classe.code,
    classeParScore: parScore.code,
    conditionBloquante: { declenchee: bloquee, critiquesNiveau1, nombreNiveau1, raisons },
    nonObserves,
    detail: { lignes, sommePoidsObserves, sommePoidsNiveaux, pointsBruts, formule },
    cascade,
  };
}

/** Validation complete de la fiche (regles de saisie + faits obligatoires au niveau 1) puis calcul. */
export function evaluerFiche(ref: Referentiel, pos: Positionnement, faits: FaitsObserves): Evaluation {
  const erreurs = verifier(ref, pos, faits);
  if (erreurs.length) throw new ObservationInvalide(erreurs);
  return evaluer(ref, pos);
}

/**
 * Score annuel : moyenne arithmetique des scores des observations (section 10), arrondie moitie superieure.
 * Les conditions bloquantes du score annuel (derniere observation de l'annee) et le nombre minimal d'observations
 * (2 ou 3 : NON ARBITRE) ne sont PAS appliques ici.
 */
export function scoreAnnuel(scoresDixiemes: readonly number[], decimales = 1): { score: number; scoreDixiemes: number; observations: number } {
  if (scoresDixiemes.length === 0) throw new Error("aucune observation");
  const n = scoresDixiemes.length;
  const somme = scoresDixiemes.reduce((s, x) => s + x, 0);
  const t = Math.floor((2 * somme + n) / (2 * n));
  return { score: t / pow10(decimales), scoreDixiemes: t, observations: n };
}
