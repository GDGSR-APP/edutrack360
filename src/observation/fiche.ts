import type { Referentiel, Positionnement, FaitsObserves } from "./calcul";
import type { MesureDef, MesuresFiche } from "./mesures";

/*
 * Fiche d'observation EN SAISIE : modele pur (sans interface), commun aux deux modes (direct / differe) et au serveur.
 *
 * REGLE QUI DECIDE LES CONTROLES : « absent n'est pas 0 ». Une mesure non saisie est ABSENTE (null, ou cle absente de `mesures`) ;
 * zero, faux et liste vide sont des REPONSES (« observe : aucun »). La soumission exige que toute mesure soit presente
 * (mesure_manquante) : un compteur qui afficherait 0 par defaut, ou une case decochee par defaut, enverrait une reponse que
 * l'evaluateur n'a pas donnee - une estimation « a l'impression » (consigne du directeur de projet). Chaque controle a donc un etat
 * « non renseigne » explicite, et seul un geste de l'evaluateur le quitte.
 *
 * Les controles sont PILOTES PAR le referentiel publie (ref.mesures, par type et par position) : aucune des 23 mesures n'est
 * codee ici, seules les correspondances vers les colonnes de la fiche le sont. Un type ou une colonne inconnus ne sont jamais
 * ignores en silence : `plan` les rend dans `inconnues`, que l'ecran affiche comme une erreur.
 */

export type Note = { id: number; ts: number; texte: string; indicateur: string };

/** Etat CANONIQUE de la fiche : secondes et comptages entiers, identiques dans les deux modes. */
export interface EtatFiche {
  effectif_present: number | null;
  duree_prevue_s: number | null;
  objet: string | null;
  duree_seance_s: number | null;
  temps_actif_s: number | null;
  temps_mort_s: number | null;
  engages: [number | null, number | null, number | null];
  reussites_sortie: number | null;
  mesures: Record<string, unknown>;
  positionnement: Positionnement;
  faits: FaitsObserves;
  notes: Note[];
}

export function etatVide(): EtatFiche {
  return {
    effectif_present: null, duree_prevue_s: null, objet: null, duree_seance_s: null, temps_actif_s: null, temps_mort_s: null,
    engages: [null, null, null], reussites_sortie: null, mesures: {}, positionnement: {}, faits: {}, notes: [],
  };
}

// ------------------------------------------------------------------------------------------------ saisie brute -> valeur

export type Parse<T> = { ok: true; valeur: T | null } | { ok: false };

/** Entier positif ou nul. Vide = NON RENSEIGNE (null), jamais 0. « 12,5 », « -3 », « abc » sont refuses. */
export function parseEntier(brut: string | null | undefined): Parse<number> {
  const t = (brut ?? "").trim();
  if (t === "") return { ok: true, valeur: null };
  if (!/^\d{1,9}$/.test(t)) return { ok: false };
  return { ok: true, valeur: Number(t) };
}

/** Duree saisie en minutes + secondes (mode differe). Les deux vides = non renseigne ; secondes de 0 a 59 ; un seul champ rempli vaut 0 pour l'autre. */
export function parseDuree(min: string | null | undefined, sec: string | null | undefined): Parse<number> {
  const m = parseEntier(min);
  const s = parseEntier(sec);
  if (!m.ok || !s.ok) return { ok: false };
  if (m.valeur === null && s.valeur === null) return { ok: true, valeur: null };
  if ((s.valeur ?? 0) > 59) return { ok: false };
  return { ok: true, valeur: (m.valeur ?? 0) * 60 + (s.valeur ?? 0) };
}

export function decomposerDuree(secondes: number | null): { min: string; sec: string } {
  if (secondes === null) return { min: "", sec: "" };
  return { min: String(Math.floor(secondes / 60)), sec: String(secondes % 60) };
}

/** Millisecondes d'un chronometre -> secondes entieres (troncature : on ne compte pas une seconde non terminee). */
export const secondesDepuisMs = (ms: number): number => Math.max(0, Math.floor(ms / 1000));

/** « 12:05 » pour 725 s. */
export const formaterDuree = (s: number): string => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

// ------------------------------------------------------------------------------------------------ liste d'options

/** Cocher / decocher une option. Decocher la derniere REVIENT A « non renseigne » : « aucune » est une reponse a part (aucuneOption). */
export function basculerOption(valeur: unknown, option: string): string[] | undefined {
  const actuelle = Array.isArray(valeur) ? (valeur as string[]) : [];
  const suivante = actuelle.includes(option) ? actuelle.filter((o) => o !== option) : [...actuelle, option];
  return suivante.length ? suivante : undefined;
}
export const aucuneOption = (): string[] => [];

// ------------------------------------------------------------------------------------------------ plan des controles

export type TypeMesure = MesureDef["type"];
const TYPES: ReadonlySet<string> = new Set(["duree", "compteur", "liste", "ratio", "ratio_effectif", "releves", "case"]);

/** Colonnes de la fiche : seule correspondance ecrite ici (code de mesure du referentiel -> colonne). */
export const COLONNES: Readonly<Record<string, "temps_actif_s" | "temps_mort_s" | "engages" | "reussites_sortie">> = {
  temps_actif: "temps_actif_s",
  temps_mort: "temps_mort_s",
  engagement: "engages",
  tache_sortie: "reussites_sortie",
};

export interface Controle {
  def: MesureDef;
  /** emplacement : colonne de la fiche, ou cle de `mesures` */
  emplacement: "temps_actif_s" | "temps_mort_s" | "engages" | "reussites_sortie" | "mesures";
}
export interface GroupeIndicateur {
  indicateur: string;
  intitule: string;
  mode_mesure: string | null;
  controles: Controle[];
}
export interface Plan {
  groupes: GroupeIndicateur[];
  /** mesures que l'ecran ne sait pas rendre (type ou colonne inconnus) : a afficher comme erreur, jamais a ignorer */
  inconnues: { code: string; raison: string }[];
}

export function plan(ref: Referentiel): Plan {
  const defs = (((ref as unknown as { mesures?: MesureDef[] }).mesures ?? []) as MesureDef[]).slice().sort((a, b) => a.position - b.position);
  const inconnues: Plan["inconnues"] = [];
  const parIndicateur = new Map<string, Controle[]>();
  for (const def of defs) {
    if (!TYPES.has(def.type)) {
      inconnues.push({ code: def.code, raison: `type de mesure inconnu : ${def.type}` });
      continue;
    }
    let emplacement: Controle["emplacement"] = "mesures";
    if (def.stockage === "colonne") {
      const col = COLONNES[def.code];
      if (!col) {
        inconnues.push({ code: def.code, raison: `colonne inconnue pour la mesure ${def.code}` });
        continue;
      }
      emplacement = col;
    } else if (def.stockage !== "json") {
      inconnues.push({ code: def.code, raison: `stockage inconnu : ${String(def.stockage)}` });
      continue;
    }
    const l = parIndicateur.get(def.indicateur) ?? [];
    l.push({ def, emplacement });
    parIndicateur.set(def.indicateur, l);
  }
  const groupes: GroupeIndicateur[] = [];
  for (const ind of ref.indicateurs.slice().sort((a, b) => a.position - b.position)) {
    const controles = parIndicateur.get(ind.code);
    if (controles) groupes.push({ indicateur: ind.code, intitule: `${ind.code} — ${ind.libelle}`, mode_mesure: ind.mode_mesure ?? null, controles });
  }
  // une mesure rattachee a un indicateur absent du referentiel ne doit pas disparaitre
  for (const [code, controles] of parIndicateur) {
    if (!groupes.some((g) => g.indicateur === code)) groupes.push({ indicateur: code, intitule: code, mode_mesure: null, controles });
  }
  return { groupes, inconnues };
}

// ------------------------------------------------------------------------------------------------ etat <-> fiche en base

/** Vue « mesures » de l'etat, pour verifierMesures (controles de coherence en direct, memes que ceux du serveur). */
export function versMesuresFiche(e: EtatFiche): MesuresFiche {
  return {
    effectif_present: e.effectif_present, duree_seance_s: e.duree_seance_s, temps_actif_s: e.temps_actif_s, temps_mort_s: e.temps_mort_s,
    engages: [...e.engages] as MesuresFiche["engages"], reussites_sortie: e.reussites_sortie, mesures: e.mesures,
  };
}

/**
 * Patch envoye a save_observation : CANONIQUE, donc identique en direct et en differe pour les memes valeurs. Les objets
 * (mesures, positionnement, faits, notes) sont REMPLACES en entier par la base : on les envoie complets. Une cle `mesures`
 * absente ou nulle n'est jamais ecrite (absent n'est pas 0). L'heure et la date de la seance ne font JAMAIS partie du patch
 * (base de la mesure de conformite des 48 h) : leur modification est une decision a part.
 */
export function construirePatch(e: EtatFiche): Record<string, unknown> {
  const mesures: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e.mesures)) if (v !== null && v !== undefined) mesures[k] = v;
  const positionnement: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e.positionnement)) if (v !== undefined) positionnement[k] = v;
  const faits: Record<string, string> = {};
  for (const [k, v] of Object.entries(e.faits)) if (typeof v === "string" && v !== "") faits[k] = v;
  return {
    effectif_present: e.effectif_present,
    duree_prevue_s: e.duree_prevue_s,
    objet: e.objet && e.objet.trim() ? e.objet : null,
    duree_seance_s: e.duree_seance_s,
    temps_actif_s: e.temps_actif_s,
    temps_mort_s: e.temps_mort_s,
    engages_1: e.engages[0],
    engages_2: e.engages[1],
    engages_3: e.engages[2],
    reussites_sortie: e.reussites_sortie,
    mesures,
    positionnement,
    faits,
    notes: e.notes,
  };
}

/** Champs de la fiche lue en base (vue v_observations) utiles a l'etat. */
export interface LigneFiche {
  effectif_present: number | null;
  duree_prevue_s: number | null;
  objet: string | null;
  duree_seance_s: number | null;
  temps_actif_s: number | null;
  temps_mort_s: number | null;
  engages_1: number | null;
  engages_2: number | null;
  engages_3: number | null;
  reussites_sortie: number | null;
  mesures: Record<string, unknown>;
  positionnement: Record<string, unknown>;
  faits: Record<string, string>;
  notes: Note[];
}

export function depuisLigne(o: LigneFiche): EtatFiche {
  return {
    effectif_present: o.effectif_present, duree_prevue_s: o.duree_prevue_s, objet: o.objet, duree_seance_s: o.duree_seance_s,
    temps_actif_s: o.temps_actif_s, temps_mort_s: o.temps_mort_s, engages: [o.engages_1, o.engages_2, o.engages_3],
    reussites_sortie: o.reussites_sortie, mesures: { ...(o.mesures ?? {}) }, positionnement: { ...(o.positionnement ?? {}) } as Positionnement,
    faits: { ...(o.faits ?? {}) }, notes: [...(o.notes ?? [])],
  };
}

/** Deux etats donnent-ils le meme patch ? (detection de « rien a enregistrer »). */
export const memePatch = (a: EtatFiche, b: EtatFiche): boolean => JSON.stringify(construirePatch(a)) === JSON.stringify(construirePatch(b));
