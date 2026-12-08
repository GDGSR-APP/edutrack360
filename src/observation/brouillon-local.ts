import { construirePatch, depuisLigne, type EtatFiche, type LigneFiche } from "./fiche";

/*
 * Filet de securite LOCAL d'une fiche en saisie : la derniere copie du patch non confirme par le serveur, gardee dans le navigateur
 * (cle par utilisateur ET par fiche). Ce n'est pas la source de verite : le serveur l'est. Le filet ne sert qu'a ne pas perdre une
 * saisie quand la sortie de page, le reseau ou la deconnexion ont empeche l'enregistrement.
 *
 *  - jamais applique en silence : l'ecran PROPOSE de reprendre ou d'abandonner (la copie peut dater d'avant un changement fait
 *    ailleurs) ;
 *  - relu de facon defensive : une forme inattendue = pas de brouillon, jamais une exception ni une valeur inventee ;
 *  - supprime des que le serveur confirme exactement ce contenu, a la validation, et a la deconnexion (donnees d'evaluation :
 *    elles ne doivent pas rester sur une tablette partagee).
 */

export const PREFIXE_LOCAL = "edutrack.";
const PREFIXE_BROUILLON = `${PREFIXE_LOCAL}brouillon.`;
/** Ancienne page de saisie (v0, supprimee) : meme nettoyage a la deconnexion. */
export const CLE_V0 = "edutrack360.observation.brouillon.v0";

export const cleBrouillon = (userId: string, observationId: string): string => `${PREFIXE_BROUILLON}${userId}.${observationId}`;
export const estCleBrouillon = (cle: string): boolean => cle.startsWith(PREFIXE_BROUILLON);
/** Cles a effacer a la deconnexion : tout ce que l'application a pose (brouillons, chronometres) et la cle de l'ancienne page. */
export const aEffacerALaDeconnexion = (cle: string): boolean => cle.startsWith(PREFIXE_LOCAL) || cle === CLE_V0;

export interface BrouillonLocal {
  /** revision de la fiche au moment de la copie */
  base: number;
  patch: Record<string, unknown>;
  /** instant de la copie (ISO) */
  at: string;
}

const ENTIERS = ["effectif_present", "duree_prevue_s", "duree_seance_s", "temps_actif_s", "temps_mort_s", "engages_1", "engages_2", "engages_3", "reussites_sortie"];
const OBJETS = ["mesures", "positionnement", "faits"];
const CLES = [...ENTIERS, "objet", ...OBJETS, "notes"];

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export const emballer = (base: number, patch: Record<string, unknown>, at: string): string => JSON.stringify({ base, patch, at } satisfies BrouillonLocal);

export function deballer(brut: string | null): BrouillonLocal | null {
  if (!brut) return null;
  try {
    const j = JSON.parse(brut) as Partial<BrouillonLocal>;
    if (!Number.isInteger(j.base) || (j.base as number) < 0 || typeof j.at !== "string" || Number.isNaN(Date.parse(j.at)) || !estObjet(j.patch)) return null;
    const p = j.patch;
    for (const k of Object.keys(p)) if (!CLES.includes(k)) return null;
    for (const k of ENTIERS) if (k in p && p[k] !== null && !(Number.isInteger(p[k]) && (p[k] as number) >= 0)) return null;
    if ("objet" in p && p.objet !== null && typeof p.objet !== "string") return null;
    for (const k of OBJETS) if (k in p && !estObjet(p[k])) return null;
    if ("notes" in p && !(Array.isArray(p.notes) && p.notes.every((n) => estObjet(n) && typeof n.texte === "string"))) return null;
    return { base: j.base as number, patch: p, at: j.at };
  } catch {
    return null;
  }
}

/** Etat de la fiche si on reprend la copie locale : la ligne du serveur recouverte par les champs du patch. */
export const etatDepuisBrouillon = (ligne: LigneFiche, b: BrouillonLocal): EtatFiche => depuisLigne({ ...ligne, ...b.patch } as LigneFiche);

/** La copie locale apporte-t-elle quelque chose que le serveur n'a pas ? (sinon : rien a proposer) */
export const apporteQuelqueChose = (ligne: LigneFiche, b: BrouillonLocal): boolean =>
  JSON.stringify(construirePatch(etatDepuisBrouillon(ligne, b))) !== JSON.stringify(construirePatch(depuisLigne(ligne)));

/** La fiche a change cote serveur depuis la copie : la reprise ecraserait ce changement. */
export const serveurPlusRecent = (ligne: { revision: number }, b: BrouillonLocal): boolean => ligne.revision > b.base;
