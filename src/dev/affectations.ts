/*
 * Canevas d'affectations enseignant-classe-matiere.
 *
 * En-tete REEL du canevas (directeur de projet, 03/12/2026) :
 *   annee_scolaire;code_etablissement;matricule_enseignant;nom;prenom;discipline;niveau;code_classe;date_debut;date_fin
 * Cle naturelle : matricule_enseignant + code_classe + discipline + annee_scolaire.
 * Le matricule est celui de l'ENSEIGNANT. Tout le format est isole dans CE fichier.
 *
 * Reste HYPOTHETIQUE (a confirmer, voir docs/dev/generateur-donnees-fictives.md) : la forme de la
 * colonne discipline (code ou libelle), le format des dates (ISO ici), le format de
 * code_classe, le separateur (; ici). Noms/prenoms/matricules : fictifs, jamais reels.
 */
import type { Assignment } from "./generate";

export const SEPARATEUR = ";";
export const COLONNES = [
  "annee_scolaire", "code_etablissement", "matricule_enseignant", "nom", "prenom",
  "discipline", "niveau", "code_classe", "date_debut", "date_fin",
] as const;

/*
 * Libelle de l'unite TEL QU'ECRIT dans le canevas (liste deroulante liee a l'onglet Listes) :
 * ECOLE <VILLE>_<CYCLE>, sans accent, ELJADIDA en un mot. Table EXPLICITE, jamais derivee
 * du code applicatif : meme principe que import_unit_aliases (une ligne par orthographe) ;
 * ELJADIDA et EL_JADIDA y sont deliberement distincts.
 */
export const LIBELLE_CANEVAS: Record<string, string> = {
  "BENGUERIR-PRIMAIRE": "ECOLE BENGUERIR_PRIMAIRE",
  "BENGUERIR-COLLEGE": "ECOLE BENGUERIR_COLLEGE",
  "BENGUERIR-LYCEE": "ECOLE BENGUERIR_LYCEE",
  "SAFI-PRIMAIRE": "ECOLE SAFI_PRIMAIRE",
  "SAFI-COLLEGE": "ECOLE SAFI_COLLEGE",
  "SAFI-LYCEE": "ECOLE SAFI_LYCEE",
  "YOUSSOUFIA-PRIMAIRE": "ECOLE YOUSSOUFIA_PRIMAIRE",
  "YOUSSOUFIA-COLLEGE": "ECOLE YOUSSOUFIA_COLLEGE",
  "YOUSSOUFIA-LYCEE": "ECOLE YOUSSOUFIA_LYCEE",
  "KHOURIBGA-COLLEGE": "ECOLE KHOURIBGA_COLLEGE",
  "KHOURIBGA-LYCEE": "ECOLE KHOURIBGA_LYCEE",
  "EL_JADIDA-PRIMAIRE": "ECOLE ELJADIDA_PRIMAIRE",
  "LAAYOUNE-PRIMAIRE": "ECOLE LAAYOUNE_PRIMAIRE",
};

export function libelleCanevas(codeApplicatif: string): string {
  const l = LIBELLE_CANEVAS[codeApplicatif];
  if (!l) throw new Error(`unite sans libelle de canevas : ${codeApplicatif}`);
  return l;
}

const esc = (v: string, sep: string) => (v.includes(sep) || /["\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Cellules deja au format fichier (une ligne = un tableau de cellules). */
export function lignesCsv(entete: readonly string[], cellules: string[][], sep = SEPARATEUR, bom = true): string {
  const lines = [entete.join(sep), ...cellules.map((c) => c.map((v) => esc(v, sep)).join(sep))];
  return (bom ? "﻿" : "") + lines.join("\r\n") + "\r\n";
}

/** Une affectation -> les 10 cellules, dans l'ordre de COLONNES. */
export function cellulesDe(r: Assignment): string[] {
  return [
    r.anneeScolaire, libelleCanevas(r.unit), r.matricule, r.nom, r.prenom,
    r.subject, r.level, r.className, r.dateDebut, r.dateFin,
  ];
}

export function toCsv(rows: Assignment[]): string {
  return lignesCsv(COLONNES, rows.map(cellulesDe));
}

export interface FichierReconstruit {
  fichier: string;
  cas: string;
  /** Motif de quarantaine que ce fichier doit declencher (quand il en vise un) ; "aucun" = fichier valide malgre l'aspect. */
  motifVise: string;
  description: string;
  contenu: string;
}

// Index des colonnes (lisibilite des modifications ci-dessous).
const C = { annee: 0, unite: 1, matricule: 2, nom: 3, prenom: 4, discipline: 5, niveau: 6, classe: 7, debut: 8, fin: 9 } as const;

/*
 * FICHIERS RECONSTRUITS : le mode de defaillance reel (le directeur choisit dans une liste
 * deroulante, il ne tape pas). Valeurs collees depuis un autre classeur, lignes hors zone
 * validee, fichier refait a la main, plus UN fichier par motif de quarantaine. Le generateur
 * n'ecrit pas le comportement attendu : les regles appartiennent a l'import.
 */
export function fichiersReconstruits(rows: Assignment[]): FichierReconstruit[] {
  const A = "LAAYOUNE-PRIMAIRE";
  const B = "SAFI-LYCEE";
  const de = (u: string, n: number) => rows.filter((r) => r.unit === u).slice(0, n);
  const base = de(A, 6).map(cellulesDe);
  const lib = libelleCanevas(A);
  const NBSP = " ";
  /** Copie des lignes de base avec une modification par ligne. */
  const mod = (f: (c: string[], i: number) => string[], src: string[][] = base) => src.map((c, i) => f([...c], i));
  const avec = (c: string[], k: number, v: string) => { c[k] = v; return c; };
  const mk = (fichier: string, cas: string, motifVise: string, description: string, contenu: string): FichierReconstruit =>
    ({ fichier, cas, motifVise, description, contenu });
  const f = (cellules: string[][], entete: readonly string[] = COLONNES, sep = SEPARATEUR, bom = true) => lignesCsv(entete, cellules, sep, bom);
  return [
    // --- valeurs collees depuis un autre classeur ---
    mk("espaces-insecables-colles.csv", "valeurs_collees", "aucun",
      "libelle d'unite colle : espace insecable devant, au milieu et en fin (doit se resoudre)",
      f(mod((c) => avec(c, C.unite, `${NBSP}ECOLE${NBSP}LAAYOUNE_PRIMAIRE${NBSP}`)))),
    mk("espaces-de-fin-et-tabulation.csv", "valeurs_collees", "aucun",
      "espace de fin puis tabulation de fin dans la cellule d'unite, une ligne sur deux",
      f(mod((c, i) => avec(c, C.unite, i % 2 ? `${lib}\t` : `${lib} `)))),
    mk("bom-dans-la-cellule.csv", "valeurs_collees", "aucun",
      "BOM (U+FEFF) colle devant le libelle de la premiere ligne de donnees",
      f(mod((c, i) => avec(c, C.unite, i === 0 ? "﻿" + lib : lib)))),
    // --- hors zone validee / refait a la main ---
    mk("lignes-hors-zone-validee.csv", "hors_zone_validee", "unite_inconnue",
      "lignes ajoutees sous la zone validee : cellule d'unite vide, puis cellule d'espaces",
      f([...base, ...mod((c, i) => avec(c, C.unite, i ? "   " : ""), de(A, 2).map(cellulesDe))])),
    mk("fichier-refait-a-la-main-faute.csv", "refait_a_la_main", "unite_inconnue",
      "faute de frappe sur le cycle : ECOLE LAAYOUNE_PRIMAIR", f(mod((c) => avec(c, C.unite, "ECOLE LAAYOUNE_PRIMAIR")))),
    mk("fichier-refait-a-la-main-minuscules.csv", "refait_a_la_main", "aucun",
      "libelle retape en minuscules avec accent (variante typographique, doit se resoudre)",
      f(mod((c) => avec(c, C.unite, "école Laayoune_Primaire")))),
    mk("code-applicatif-colle.csv", "refait_a_la_main", "unite_inconnue",
      "code applicatif de l'application colle a la place du libelle du canevas", f(mod((c) => avec(c, C.unite, A)))),
    mk("el-jadida-avec-souligne.csv", "refait_a_la_main", "unite_inconnue",
      "EL_JADIDA au lieu de ELJADIDA : orthographe qui n'est PAS celle du canevas",
      f(mod((c) => avec(c, C.unite, "ECOLE EL_JADIDA_PRIMAIRE"), de("EL_JADIDA-PRIMAIRE", 4).map(cellulesDe)))),
    mk("enregistre-par-un-tableur-virgules.csv", "refait_a_la_main", "aucun",
      "reenregistre par un tableur : separateur virgule et sans BOM (doit etre lu)", f(base, COLONNES, ",", false)),
    mk("entete-renomme.csv", "refait_a_la_main", "aucun",
      "en-tete retape : 'unite' au lieu de 'code_etablissement' (a rejeter comme fichier, pas ligne par ligne)",
      f(base, ["annee_scolaire", "unite", ...COLONNES.slice(2)])),
    // --- plusieurs unites (valides) dans un meme fichier : pas une regle, le perimetre decide ---
    mk("deux-etablissements-dans-un-fichier.csv", "unites_multiples", "aucun",
      "deux unites valides dans un fichier : n'est pas un invariant technique, le controle de perimetre decide",
      f([...de(A, 3).map(cellulesDe), ...de(B, 3).map(cellulesDe)])),
    // --- UN fichier par motif de quarantaine ---
    mk("motif-matricule-vide.csv", "motif", "matricule_vide", "matricule_enseignant vide sur la 3e ligne",
      f(mod((c, i) => (i === 2 ? avec(c, C.matricule, "") : c)))),
    mk("motif-discipline-non-reconnue.csv", "motif", "discipline_non_reconnue", "discipline hors liste sur la 2e ligne",
      f(mod((c, i) => (i === 1 ? avec(c, C.discipline, "ASTROLOGIE") : c)))),
    mk("motif-classe-inexistante.csv", "motif", "classe_inexistante", "code_classe qui n'existe pas dans l'unite (4AP-Q) sur la 4e ligne",
      f(mod((c, i) => (i === 3 ? avec(avec(c, C.classe, "4AP-Q"), C.niveau, "4AP") : c)))),
    mk("motif-niveau-incoherent-avec-le-cycle.csv", "motif", "niveau_incoherent_avec_le_cycle",
      "niveau 2BAC dans une unite primaire (5e ligne)", f(mod((c, i) => (i === 4 ? avec(c, C.niveau, "2BAC") : c)))),
    mk("motif-dates-incoherentes.csv", "motif", "dates_incoherentes", "date_fin anterieure a date_debut (1re ligne)",
      f(mod((c, i) => (i === 0 ? avec(avec(c, C.debut, "2027-06-30"), C.fin, "2026-09-01") : c)))),
    mk("motif-ligne-incomplete.csv", "motif", "ligne_incomplete", "ligne tronquee : 6 cellules au lieu de 10 (2e ligne)",
      f(mod((c, i) => (i === 1 ? c.slice(0, 6) : c)))),
    mk("motif-doublon-dans-le-fichier.csv", "motif", "doublon_dans_le_fichier",
      "meme cle naturelle (matricule + classe + discipline + annee) deux fois, dates differentes",
      f([...base, avec(avec([...base[0]], C.debut, "2027-01-04"), C.fin, "2027-06-30")])),
  ];
}
