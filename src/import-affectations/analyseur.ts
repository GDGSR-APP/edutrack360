/*
 * Analyseur du canevas d'affectations : lignes brutes de l'onglet -> lignes pour la fonction SQL
 * preview/apply_assignment_import. Regles tranchees par le directeur de projet (04/12/2026) :
 *  1. lignes d'exemple IGNOREES uniquement si TOUTES les cellules sont identiques aux exemples (compte rendu) ;
 *     une ligne partiellement modifiee est une donnee ;
 *  2. l'en-tete est retrouve PAR SON CONTENU, jamais par sa position ; la ligne qui le suit n'est sautee que si
 *     elle ne s'analyse pas comme une donnee (ligne d'aide) ;
 *  3. dates en texte acceptees (JJ/MM/AAAA, AAAA-MM-JJ) et COMPTEES ; une date illisible est transmise brute (la
 *     base la classe en dates_incoherentes) ;
 *  4. lignes vides ignorees ;
 *  5. en-tete renomme ou introuvable : le fichier ENTIER est rejete ;
 *  6. formules : la valeur en cache est lue telle quelle (jamais evaluee) ;
 *  7. le numero de ligne rendu est le numero de ligne EXCEL (indice + 1) : tout le dispositif de quarantaine en depend.
 */
import { COLONNES, EXEMPLES, LIGNES_RECHERCHE_ENTETE, MAX_LIGNES } from "./canevas";
import { FichierRejete, lireOnglet, type CelluleBrute, type LigneBrute, type OptionsLecture } from "./lecteur";

export interface LigneImport {
  ligne: number;
  annee: string;
  unite: string;
  matricule: string;
  nom: string;
  prenom: string;
  discipline: string;
  niveau: string;
  classe: string;
  date_debut: string;
  date_fin: string;
}

export interface ResultatAnalyse {
  lignes: LigneImport[];
  ligneEntete: number;
  /** numero Excel de la ligne d'aide sautee, ou null */
  ligneAide: number | null;
  exemplesIgnores: number;
  /** Lignes NON vides de la zone de donnees (ligne d'aide exclue), comptees a part : zone = lues + exemples ignores, sinon le fichier est rejete. */
  lignesZone: number;
  datesLuesCommeTexte: number;
}

const IDX_DEBUT = 8;
const IDX_FIN = 9;

/** AAAA-MM-JJ valide, sinon null. */
function iso(a: number, m: number, j: number): string | null {
  const d = new Date(Date.UTC(a, m - 1, j));
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== j) return null;
  return `${String(a).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(j).padStart(2, "0")}`;
}

/** Date lue dans une cellule : vraie date, ou texte JJ/MM/AAAA / AAAA-MM-JJ. `texte` signale la lecture en texte. */
export function lireDate(c: CelluleBrute): { iso: string | null; texte: boolean } {
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? { iso: null, texte: false } : { iso: c.toISOString().slice(0, 10), texte: false };
  if (typeof c !== "string") return { iso: null, texte: false };
  const t = c.trim();
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (m) return { iso: iso(+m[3], +m[2], +m[1]), texte: true };
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m) return { iso: iso(+m[1], +m[2], +m[3]), texte: true };
  return { iso: null, texte: false };
}

function enTexte(c: CelluleBrute | undefined): string {
  if (c === null || c === undefined) return "";
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? "" : c.toISOString().slice(0, 10);
  return String(c).trim();
}

const estVide = (l: LigneBrute) => COLONNES.every((_, i) => enTexte(l[i]) === "");

function formeCanonique(l: LigneBrute): string[] {
  return COLONNES.map((_, i) => {
    if (i === IDX_DEBUT || i === IDX_FIN) return lireDate(l[i]).iso ?? enTexte(l[i]);
    return enTexte(l[i]);
  });
}

const estExemple = (l: LigneBrute) => {
  const f = formeCanonique(l);
  return EXEMPLES.some((e) => e.every((v, i) => v === f[i]));
};

/** Ressemble a une donnee : annee scolaire AAAA-AAAA, ou date de debut lisible. */
const ressembleADonnee = (l: LigneBrute) =>
  /^\d{4}-\d{4}$/.test(enTexte(l[0])) || lireDate(l[IDX_DEBUT]).iso !== null;

export function analyserLignes(brutes: readonly LigneBrute[]): ResultatAnalyse {
  const attendu = COLONNES.join(";");
  let idxEntete = -1;
  for (let i = 0; i < Math.min(brutes.length, LIGNES_RECHERCHE_ENTETE); i++) {
    if (COLONNES.every((_, c) => enTexte(brutes[i][c]) === COLONNES[c])) { idxEntete = i; break; }
  }
  if (idxEntete < 0) {
    throw new FichierRejete("entete_introuvable", `en-tete introuvable dans les ${LIGNES_RECHERCHE_ENTETE} premieres lignes : attendu ${attendu}`);
  }

  const out: ResultatAnalyse = { lignes: [], ligneEntete: idxEntete + 1, ligneAide: null, exemplesIgnores: 0, lignesZone: 0, datesLuesCommeTexte: 0 };
  for (let i = idxEntete + 1; i < brutes.length; i++) {
    const l = brutes[i];
    if (estVide(l)) continue;
    if (i === idxEntete + 1 && !ressembleADonnee(l)) { out.ligneAide = i + 1; continue; }
    if (estExemple(l)) { out.exemplesIgnores++; continue; }
    const d = lireDate(l[IDX_DEBUT]);
    const f = lireDate(l[IDX_FIN]);
    if (d.texte && d.iso) out.datesLuesCommeTexte++;
    if (f.texte && f.iso) out.datesLuesCommeTexte++;
    out.lignes.push({
      ligne: i + 1,
      annee: enTexte(l[0]),
      unite: enTexte(l[1]),
      matricule: enTexte(l[2]),
      nom: enTexte(l[3]),
      prenom: enTexte(l[4]),
      discipline: enTexte(l[5]),
      niveau: enTexte(l[6]),
      classe: enTexte(l[7]),
      date_debut: d.iso ?? enTexte(l[IDX_DEBUT]),
      date_fin: f.iso ?? enTexte(l[IDX_FIN]),
    });
    if (out.lignes.length > MAX_LIGNES) throw new FichierRejete("trop_de_lignes", `plus de ${MAX_LIGNES} lignes de donnees`);
  }
  // Decompte INDEPENDANT de la boucle ci-dessus : toutes les lignes non vides sous l'en-tete, moins la ligne d'aide.
  out.lignesZone = brutes.slice(idxEntete + 1).filter((l) => !estVide(l)).length - (out.ligneAide === null ? 0 : 1);
  // GARDE DE COHERENCE : une ligne ne disparait jamais en silence. Defaut interne si le decompte ne tombe pas juste.
  if (out.lignesZone !== out.lignes.length + out.exemplesIgnores) {
    throw new Error(`analyse incoherente : ${out.lignesZone} lignes dans la zone, ${out.lignes.length} lues + ${out.exemplesIgnores} ignorees`);
  }
  return out;
}

/** Garde amont + lecture bornee a l'onglet Affectations + analyse. Rejette le fichier entier si la structure est invalide. */
export async function analyserClasseur(octets: Uint8Array, options: OptionsLecture = {}): Promise<ResultatAnalyse> {
  return analyserLignes(await lireOnglet(octets, options));
}
