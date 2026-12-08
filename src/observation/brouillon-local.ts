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

// ------------------------------------------------------------------------------------------------ expiration et purge

const jourMaroc = (ms: number): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

/**
 * Une copie ne survit pas a la journee (heure du Maroc) : elle sert a passer un plantage ou une coupure, pas a passer la nuit sur
 * un appareil. Une copie dont la date est illisible ou posterieure a maintenant est aussi perimee (horloge deregleee : on ne garde pas).
 */
export function estPerimee(b: BrouillonLocal, maintenant: number): boolean {
  const t = Date.parse(b.at);
  return Number.isNaN(t) || t > maintenant + 5 * 60_000 || jourMaroc(t) !== jourMaroc(maintenant);
}

/** Identifiant de l'utilisateur auquel une cle locale est rattachee (`edutrack.<sorte>.<utilisateur>.<fiche>`), null si la forme est inconnue. */
export function proprietaireDeLaCle(cle: string): string | null {
  const m = /^edutrack\.[a-z]+\.([0-9a-f-]{36})\.[0-9a-f-]{36}$/.exec(cle);
  return m ? m[1] : null;
}

/**
 * Cles a EFFACER a l'ouverture d'une session par `userId`. Les copies gardees dans le navigateur sont lisibles par n'importe qui
 * ouvre la console : le rattachement a un compte ne protege que l'affichage. Donc, des qu'un compte se connecte :
 *  - tout ce qui appartient a un AUTRE compte part ;
 *  - tout ce que l'application a pose sous une forme inconnue part (fermeture par defaut) ;
 *  - la cle de l'ancienne page de saisie part ;
 *  - ses propres copies parties : perimees (fin de journee) ou illisibles.
 */
export function clesAPurger(entrees: ReadonlyArray<readonly [string, string | null]>, userId: string, maintenant: number): string[] {
  const out: string[] = [];
  for (const [cle, valeur] of entrees) {
    if (cle === CLE_V0) { out.push(cle); continue; }
    if (!cle.startsWith(PREFIXE_LOCAL)) continue;
    const proprio = proprietaireDeLaCle(cle);
    if (proprio === null || proprio !== userId) { out.push(cle); continue; }
    if (estCleBrouillon(cle)) {
      const b = deballer(valeur);
      if (b === null || estPerimee(b, maintenant)) out.push(cle);
    }
  }
  return out;
}

