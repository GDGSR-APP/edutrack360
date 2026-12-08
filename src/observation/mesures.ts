/*
 * Mesures releves pendant (mode direct) ou apres (mode differe) la seance : UNE SEULE forme canonique, identique dans les deux
 * modes (durees en secondes entieres, comptages entiers) pour que les scores restent comparables d'un evaluateur a l'autre.
 * Fonction pure partagee par l'ecran (les deux modes) et le serveur a la soumission. Les definitions de mesures (codes, types,
 * options) viennent du referentiel publie en base ; seules les COHERENCES entre mesures sont ecrites ici, et elles decoulent
 * des definitions du lexique (section 8) : le temps actif et le temps mort sont rapportes a la duree totale de la seance ;
 * le taux d'engagement et la tache de sortie sont rapportes a l'effectif present.
 * Un brouillon n'est jamais refuse : ces controles signalent ; seule la SOUMISSION les exige (et la base les re-controle).
 */
import type { Referentiel } from "./calcul";
import { libelleChamp } from "./libelles";

export type ModeSaisie = "direct" | "differe";

export interface MesuresFiche {
  effectif_present: number | null;
  /** duree TOTALE de la seance (lexique : « rapporte a la duree totale de la seance ») ; chronometre de seance en direct */
  duree_seance_s: number | null;
  temps_actif_s: number | null;
  temps_mort_s: number | null;
  /** trois releves : debut, milieu, fin (nombre d'apprenants visiblement occupes a la tache) */
  engages: [number | null, number | null, number | null];
  reussites_sortie: number | null;
  /** compteurs (entiers), listes (codes d'options), ratios : {interroges, capables} ou entier, selon la definition */
  mesures: Record<string, unknown>;
}

export type CodeErreurMesure =
  | "valeur_invalide"
  | "effectif_requis"
  | "duree_depassee"
  | "engagement_depasse"
  | "reussites_depassees"
  | "participation_depassee"
  | "questions_incoherentes"
  | "reformulation_incoherente"
  | "option_inconnue"
  | "mesure_manquante";
export interface ErreurMesure {
  code: CodeErreurMesure;
  mesure?: string;
  message: string;
}

const entier = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const present = (v: unknown) => v !== null && v !== undefined;

export function mesuresVides(): MesuresFiche {
  return { effectif_present: null, duree_seance_s: null, temps_actif_s: null, temps_mort_s: null, engages: [null, null, null], reussites_sortie: null, mesures: {} };
}

export function verifierMesures(ref: Referentiel, f: MesuresFiche, opts: { soumission?: boolean } = {}): ErreurMesure[] {
  const e: ErreurMesure[] = [];
  const defs = ((ref as unknown as { mesures?: MesureDef[] }).mesures ?? []) as MesureDef[];
  const effectif = f.effectif_present;
  const typeEntier = (nom: string, v: unknown) => {
    if (present(v) && !entier(v)) e.push({ code: "valeur_invalide", mesure: nom, message: `${libelleChamp(ref, nom)} : entier positif ou nul attendu` });
  };
  for (const [nom, v] of Object.entries({ effectif_present: f.effectif_present, duree_seance_s: f.duree_seance_s, temps_actif_s: f.temps_actif_s, temps_mort_s: f.temps_mort_s, reussites_sortie: f.reussites_sortie })) typeEntier(nom, v);
  f.engages.forEach((v, i) => typeEntier(`engagement ${i + 1}`, v));
  if (present(effectif) && entier(effectif) && effectif < 1) e.push({ code: "valeur_invalide", mesure: "effectif_present", message: "effectif présent : au moins 1" });

  // temps actif + temps mort <= duree de la seance
  if (entier(f.temps_actif_s) && entier(f.temps_mort_s) && entier(f.duree_seance_s) && f.temps_actif_s + f.temps_mort_s > f.duree_seance_s) {
    e.push({ code: "duree_depassee", message: "temps actif + temps mort dépassent la durée de la séance" });
  }
  for (const [nom, v] of [["temps actif", f.temps_actif_s], ["temps mort", f.temps_mort_s]] as const) {
    if (entier(v) && entier(f.duree_seance_s) && v > f.duree_seance_s) e.push({ code: "duree_depassee", message: `${nom} supérieur à la durée de la séance` });
  }
  // chaque releve d'engagement et la tache de sortie <= effectif present
  f.engages.forEach((v, i) => {
    if (entier(v) && entier(effectif) && v > effectif) e.push({ code: "engagement_depasse", mesure: `engagement ${i + 1}`, message: `${libelleChamp(ref, `engagement ${i + 1}`)} : ${v} engagés pour ${effectif} présents` });
  });
  if (entier(f.reussites_sortie) && entier(effectif) && f.reussites_sortie > effectif) {
    e.push({ code: "reussites_depassees", mesure: "tache_sortie", message: `tâche de sortie : ${f.reussites_sortie} réussites pour ${effectif} présents` });
  }
  if (opts.soumission && !entier(effectif)) e.push({ code: "effectif_requis", mesure: "effectif_present", message: "effectif présent requis" });

  // mesures definies par le referentiel
  const m = f.mesures;
  for (const d of defs) {
    if (d.stockage !== "json") continue;
    const v = m[d.code];
    if (d.type === "compteur") {
      if (present(v) && !entier(v)) e.push({ code: "valeur_invalide", mesure: d.code, message: `${d.libelle} : entier positif ou nul attendu` });
    } else if (d.type === "liste") {
      if (present(v)) {
        const codes = new Set((d.options ?? []).map((o) => o.code));
        if (!Array.isArray(v) || v.some((x) => !codes.has(x as string))) e.push({ code: "option_inconnue", mesure: d.code, message: `${d.libelle} : option inconnue` });
      }
    } else if (d.type === "ratio") {
      if (present(v)) {
        const r = v as { interroges?: unknown; capables?: unknown };
        const [min, max] = (d.bornes as { interroges?: [number, number] } | undefined)?.interroges ?? [0, Infinity];
        if (!entier(r.interroges) || !entier(r.capables)) e.push({ code: "valeur_invalide", mesure: d.code, message: `${d.libelle} : deux entiers attendus` });
        else if (r.capables > r.interroges || r.interroges < min || r.interroges > max) {
          e.push({ code: "reformulation_incoherente", mesure: d.code, message: `${d.libelle} : ${min} à ${max} apprenants interrogés, et pas plus de capables que d'interrogés` });
        }
      }
    } else if (d.type === "ratio_effectif") {
      if (present(v) && !entier(v)) e.push({ code: "valeur_invalide", mesure: d.code, message: `${d.libelle} : entier positif ou nul attendu` });
      // toute mesure « sur l'effectif present » est bornee par l'effectif (participation, reponses recueillies)
      if (entier(v) && entier(effectif) && v > effectif) {
        e.push({ code: "participation_depassee", mesure: d.code, message: `${d.libelle} : ${v} apprenants pour ${effectif} présents` });
      }
    } else if (d.type === "case") {
      if (present(v) && typeof v !== "boolean") e.push({ code: "valeur_invalide", mesure: d.code, message: `${d.libelle} : oui ou non attendu` });
    }
  }
  if (entier(m["questions_haut_niveau"]) && entier(m["questions_total"]) && (m["questions_haut_niveau"] as number) > (m["questions_total"] as number)) {
    e.push({ code: "questions_incoherentes", mesure: "questions_haut_niveau", message: "plus de questions de haut niveau que de questions posées" });
  }
  if (opts.soumission) {
    // a la soumission, rien n'est estime : toute mesure definie doit etre renseignee (0 est une valeur, l'absence n'en est pas une)
    const requis: [string, unknown][] = [["duree_seance_s", f.duree_seance_s], ["temps_actif", f.temps_actif_s], ["temps_mort", f.temps_mort_s], ["tache_sortie", f.reussites_sortie], ...f.engages.map((v, i) => [`engagement ${i + 1}`, v] as [string, unknown])];
    for (const [nom, v] of requis) if (!present(v)) e.push({ code: "mesure_manquante", mesure: nom, message: `${libelleChamp(ref, nom)} : à renseigner` });
    for (const d of defs) if (d.stockage === "json" && !present(m[d.code])) e.push({ code: "mesure_manquante", mesure: d.code, message: `${d.libelle} : à renseigner` });
  }
  return e;
}

export interface MesureDef {
  code: string;
  libelle: string;
  type: "duree" | "compteur" | "liste" | "ratio" | "ratio_effectif" | "releves" | "case";
  indicateur: string;
  stockage: "colonne" | "json";
  definition?: string;
  options?: { code: string; libelle: string }[];
  bornes?: unknown;
  a_confirmer?: string;
  position: number;
}

/** Taux d'engagement : moyenne des releves rapportes a l'effectif present (lexique), en pourcentage a une decimale. */
export function tauxEngagement(f: MesuresFiche): number | null {
  if (!entier(f.effectif_present) || f.effectif_present < 1 || f.engages.some((v) => !entier(v))) return null;
  const s = (f.engages as number[]).reduce((a, b) => a + b, 0);
  return Math.round((s * 1000) / (3 * f.effectif_present)) / 10;
}
