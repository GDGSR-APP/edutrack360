/*
 * Canevas d'affectations enseignant-classe-matiere : CLASSEUR EXCEL (.xlsx), pas un CSV
 * (directeur de projet, 03/12/2026). Les directeurs renvoient du .xlsx, lu directement.
 *
 * Structure REELLE :
 *   - trois onglets : Consignes, Affectations, Listes ; les donnees sont dans Affectations ;
 *   - lignes 1 et 2 : titre et sous-titre FUSIONNES ; ligne 3 : EN-TETE ; ligne 4 : une aide par
 *     colonne, en italique (pas une donnee) ; lignes 5 a 7 : trois EXEMPLES grises que les consignes
 *     demandent de supprimer (beaucoup ne le font pas) ; donnees a partir de la LIGNE 8 ;
 *   - listes deroulantes + validation de donnees liees a l'onglet Listes ;
 *   - dates = vraies dates Excel affichees JJ/MM/AAAA ; date_fin vide = jusqu'a la fin de l'annee.
 * En-tete : annee_scolaire;code_etablissement;matricule_enseignant;nom;prenom;discipline;niveau;code_classe;date_debut;date_fin
 * Cle naturelle : matricule_enseignant + code_classe + discipline + annee_scolaire.
 *
 * Inventes ici (aucun modele reel fourni) : le TEXTE des consignes et des aides, les intitules des
 * colonnes de l'onglet Listes, l'etendue de la zone validee (lignes 5 a 504), les styles.
 * Noms, prenoms, matricules : fictifs, jamais reels.
 */
import { ecrireProvisoire } from "../referentiel/adaptateur";
import ExcelJS from "exceljs";
import type { Assignment, TeacherRef } from "./generate";

// Textes REELS du canevas (fournis par le directeur de projet le 04/12/2026).
export const TITRE = "Affectations enseignant – classe – matière  |  2026-2027";
export const SOUS_TITRE =
  "Une ligne par enseignant, classe et matière. Cellules bleues : liste déroulante. Cellules jaunes : saisie libre. Supprimer les trois lignes d'exemple avant envoi.";
export const BLEU = "FFDDEBF7";
export const JAUNE = "FFFFF2CC";
/** colonnes (1-based) a liste deroulante = bleues ; les autres = saisie libre = jaunes */
export const COLONNES_BLEUES = [1, 2, 6, 7] as const;

export const ONGLETS = ["Consignes", "Affectations", "Listes"] as const;
export const COLONNES = [
  "annee_scolaire", "code_etablissement", "matricule_enseignant", "nom", "prenom",
  "discipline", "niveau", "code_classe", "date_debut", "date_fin",
] as const;
export const LIGNE_ENTETE = 3;
export const LIGNE_AIDE = 4;
export const LIGNES_EXEMPLES = [5, 6, 7] as const;
export const PREMIERE_LIGNE_DONNEES = 8;
/** Derniere ligne de la zone portant la validation de donnees (le reste du classeur n'est pas protege). */
export const ZONE_VALIDEE_FIN = 504;
export const FORMAT_DATE = "dd/mm/yyyy";

// Valeurs fermees (directeur de projet).
export const ANNEES = ["2026-2027"] as const;
export const DISCIPLINES = ["Francais", "Arabe", "Mathematiques"] as const;
export const NIVEAUX = ["4AP", "5AP", "6AP", "1AC", "2AC", "3AC", "TC", "1BAC", "2BAC"] as const;

/*
 * Libelle de l'unite TEL QU'ECRIT dans le canevas : ECOLE <VILLE>_<CYCLE>, sans accent, ELJADIDA en
 * un mot. Table EXPLICITE, jamais derivee du code applicatif (meme principe que import_unit_aliases).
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

/** Une cellule : texte, nombre, vraie date Excel, ou vide. */
export type Cell = string | number | Date | null;

/** AAAA-MM-JJ -> date Excel (minuit UTC : aucun decalage de fuseau) ; "" -> vide. */
export const jour = (iso: string): Date | null => {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/** Les trois lignes d'exemple, TELLES QUELLES (directeur de projet). */
export const EXEMPLES: readonly Cell[][] = [
  ["2026-2027", "ECOLE LAAYOUNE_PRIMAIRE", "X000001", "EXEMPLE", "Enseignant 1", "Francais", "6AP", "6AP-A", jour("2026-09-07"), null],
  ["2026-2027", "ECOLE LAAYOUNE_PRIMAIRE", "X000001", "EXEMPLE", "Enseignant 1", "Francais", "6AP", "6AP-B", jour("2026-09-07"), null],
  ["2026-2027", "ECOLE LAAYOUNE_PRIMAIRE", "X000002", "EXEMPLE", "Enseignant 2", "Mathematiques", "5AP", "5AP-A", jour("2026-09-07"), jour("2027-01-30")],
];

/** Une affectation -> les 10 cellules, dans l'ordre de COLONNES. */
export function cellulesDe(r: Assignment): Cell[] {
  return [
    r.anneeScolaire, libelleCanevas(r.unit), r.matricule, r.nom, r.prenom,
    r.subject, r.level, r.className, jour(r.dateDebut), jour(r.dateFin),
  ];
}

export interface OptionsClasseur {
  /** vides (defaut) : lignes 5-7 grisees mais videes ; intacts : les trois exemples ; supprimes : lignes supprimees (donnees des la ligne 5) ; ecrases : les 3 premieres lignes de donnees ecrasent les exemples. */
  exemples?: "vides" | "intacts" | "supprimes" | "ecrases";
  nomOngletAffectations?: string;
  entete?: readonly string[];
  /** Une ligne inseree AVANT l'en-tete : l'en-tete n'est plus en ligne 3. */
  ligneAvantEntete?: boolean;
  sansLigneAide?: boolean;
  lignesVidesIntercalees?: boolean;
  /** Lignes ecrites bien en dessous de la zone validee (collees d'ailleurs). */
  horsZone?: Cell[][];
}

const AIDES = [
  "Liste : annee scolaire", "Liste : etablissement", "Matricule de l'enseignant", "Nom de famille", "Prenom",
  "Liste : discipline", "Liste : niveau", "Code de la classe (ex. 6AP-A)", "JJ/MM/AAAA", "JJ/MM/AAAA ; vide = fin d'annee",
];
const GRIS = "FFD9D9D9";

/** Construit le classeur .xlsx (octets). Les lignes de donnees ont les 10 cellules de COLONNES. */
export async function classeur(lignes: Cell[][], o: OptionsClasseur = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "generateur-fictif";
  wb.created = wb.modified = new Date(Date.UTC(2026, 8, 1));

  const consignes = wb.addWorksheet("Consignes");
  [
    "CONSIGNES (texte fictif de dev)",
    "1. Renseigner l'onglet Affectations, une ligne par enseignant, classe et discipline.",
    "2. Choisir les valeurs dans les listes deroulantes.",
    "3. Supprimer les trois lignes d'exemple grisees avant de renvoyer le fichier.",
    "4. Renvoyer le fichier complet corrige.",
  ].forEach((t, i) => (consignes.getCell(i + 1, 1).value = t));

  const ws = wb.addWorksheet(o.nomOngletAffectations ?? "Affectations");
  const listes = wb.addWorksheet("Listes");
  const colonnesListes: [string, readonly string[]][] = [
    ["annee_scolaire", ANNEES], ["code_etablissement", Object.values(LIBELLE_CANEVAS)], ["discipline", DISCIPLINES], ["niveau", NIVEAUX],
  ];
  colonnesListes.forEach(([nom, vals], c) => {
    listes.getCell(1, c + 1).value = nom;
    vals.forEach((v, i) => (listes.getCell(i + 2, c + 1).value = v));
  });
  const plage = (c: number, n: number) => `Listes!$${"ABCD"[c]}$2:$${"ABCD"[c]}$${n + 1}`;

  // --- lignes 1 et 2 : titre et sous-titre fusionnes
  ws.mergeCells("A1:J1");
  ws.mergeCells("A2:J2");
  ws.getCell("A1").value = TITRE;
  ws.getCell("A1").font = { bold: true, size: 14 };
  ws.getCell("A2").value = SOUS_TITRE;

  // --- suite : (note) en-tete, aide, exemples, donnees
  let r = 3;
  if (o.ligneAvantEntete) ws.getCell(r++, 1).value = "ligne inseree par un directeur";
  const rEntete = r++;
  (o.entete ?? COLONNES).forEach((n, c) => {
    const cell = ws.getCell(rEntete, c + 1);
    cell.value = n;
    cell.font = { bold: true };
  });
  if (!o.sansLigneAide) {
    AIDES.forEach((t, c) => {
      const cell = ws.getCell(r, c + 1);
      cell.value = t;
      cell.font = { italic: true, color: { argb: "FF666666" } };
    });
    r++;
  }
  const ecrire = (row: number, cells: readonly Cell[], gris = false) => {
    cells.forEach((v, c) => {
      const cell = ws.getCell(row, c + 1);
      if (v !== null) {
        cell.value = v;
        if (v instanceof Date) cell.numFmt = FORMAT_DATE;
      }
      if (gris) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GRIS } };
        cell.font = { color: { argb: "FF808080" } };
      }
    });
    // les cellules de date vides gardent le format de date
    if (cells.length >= 10) { ws.getCell(row, 9).numFmt = FORMAT_DATE; ws.getCell(row, 10).numFmt = FORMAT_DATE; }
  };
  const exemples = o.exemples ?? "vides";
  let reste = lignes;
  if (exemples === "intacts") EXEMPLES.forEach((e) => ecrire(r++, e, true));
  else if (exemples === "vides") for (let i = 0; i < 3; i++) ecrire(r++, new Array(10).fill(null), true);
  else if (exemples === "ecrases") {
    reste = lignes.slice(3);
    lignes.slice(0, 3).forEach((l) => ecrire(r++, l, true));
  }
  // "supprimes" : rien, les donnees commencent juste apres la ligne d'aide
  reste.forEach((l, i) => {
    ecrire(r++, l);
    if (o.lignesVidesIntercalees && i % 3 === 2) r++;
  });
  (o.horsZone ?? []).forEach((l, i) => ecrire(ZONE_VALIDEE_FIN + 100 + i, l));

  // --- couleurs : bleu = liste deroulante, jaune = saisie libre (zone de saisie, avant les exemples gris)
  for (let row = PREMIERE_LIGNE_DONNEES; row <= ZONE_VALIDEE_FIN; row++)
    for (let c = 1; c <= 10; c++) {
      const cell = ws.getCell(row, c);
      if (cell.fill) continue; // les exemples decales (grises) gardent leur gris
      cell.fill = {
        type: "pattern", pattern: "solid",
        fgColor: { argb: (COLONNES_BLEUES as readonly number[]).includes(c) ? BLEU : JAUNE },
      };
    }

  // --- validation de donnees (zone validee : lignes 5 a ZONE_VALIDEE_FIN), listes liees a Listes
  const debutDate = new Date(Date.UTC(2020, 0, 1));
  for (let row = 5; row <= ZONE_VALIDEE_FIN; row++) {
    ws.getCell(row, 1).dataValidation = { type: "list", allowBlank: true, formulae: [plage(0, ANNEES.length)] };
    ws.getCell(row, 2).dataValidation = { type: "list", allowBlank: true, formulae: [plage(1, 13)] };
    ws.getCell(row, 6).dataValidation = { type: "list", allowBlank: true, formulae: [plage(2, DISCIPLINES.length)] };
    ws.getCell(row, 7).dataValidation = { type: "list", allowBlank: true, formulae: [plage(3, NIVEAUX.length)] };
    for (const c of [9, 10])
      ws.getCell(row, c).dataValidation = { type: "date", operator: "greaterThan", allowBlank: true, formulae: [debutDate] };
  }
  [12, 26, 22, 18, 16, 16, 8, 12, 12, 12].forEach((w, c) => (ws.getColumn(c + 1).width = w));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function classeurUnite(rows: Assignment[]): Promise<Buffer> {
  return classeur(rows.map(cellulesDe));
}

/** Referentiel officiel des enseignants, FICTIF. Le format de fichier vit dans src/referentiel/adaptateur.ts. */
export function referentielCsv(teachers: TeacherRef[]): string {
  return ecrireProvisoire(
    teachers.map((t) => ({
      matricule: t.matricule, nom: t.nom, prenom: t.prenom, emploi: t.emploi, discipline: t.discipline,
      code_discipline: t.codeDiscipline, site: t.site, cycle: t.cycle,
    }))
  );
}

export interface FichierReconstruit {
  fichier: string;
  cas: string;
  /**
   * Motif de quarantaine vise ; "aucun" = doit etre lu normalement ; "fichier_rejete" = structure
   * invalide, rejet du fichier entier ; "a_decider" = le comportement attendu n'est PAS encore tranche.
   */
  motifVise: string;
  description: string;
  contenu: Buffer;
}

const C = { annee: 0, unite: 1, matricule: 2, nom: 3, prenom: 4, discipline: 5, niveau: 6, classe: 7, debut: 8, fin: 9 } as const;

/*
 * CLASSEURS RECONSTRUITS : le mode de defaillance reel (le directeur choisit dans des listes
 * deroulantes, mais la validation ne protege pas ce qu'on COLLE). Structure du classeur abimee,
 * valeurs collees, lignes hors zone validee, fichier refait a la main, plus un fichier par motif.
 * Le generateur n'ecrit pas le comportement attendu : les regles appartiennent a l'import.
 */
export async function fichiersReconstruits(rows: Assignment[]): Promise<FichierReconstruit[]> {
  const A = "LAAYOUNE-PRIMAIRE";
  const B = "SAFI-LYCEE";
  const de = (u: string, n: number) => rows.filter((r) => r.unit === u).slice(0, n).map(cellulesDe);
  const base = de(A, 6);
  const lib = libelleCanevas(A);
  const NBSP = " ";
  const mod = (f: (c: Cell[], i: number) => Cell[], src: Cell[][] = base) => src.map((c, i) => f([...c], i));
  const avec = (c: Cell[], k: number, v: Cell): Cell[] => { c[k] = v; return c; };
  const sortie: FichierReconstruit[] = [];
  const add = async (fichier: string, cas: string, motifVise: string, description: string, lignes: Cell[][], o: OptionsClasseur = {}) =>
    sortie.push({ fichier, cas, motifVise, description, contenu: await classeur(lignes, o) });

  // --- structure du classeur
  await add("exemples-non-supprimes.xlsx", "structure", "a_decider",
    "les trois lignes d'exemple grisees (lignes 5-7) NON supprimees, donnees reelles a partir de la ligne 8", base, { exemples: "intacts" });
  await add("exemples-lignes-supprimees.xlsx", "structure", "a_decider",
    "lignes d'exemple SUPPRIMEES (et non videes) : les donnees commencent ligne 5, pas ligne 8", base, { exemples: "supprimes" });
  await add("exemples-ecrases-par-des-donnees.xlsx", "structure", "a_decider",
    "les trois premieres lignes de donnees ecrasent les exemples (lignes 5-7, encore grisees)", base, { exemples: "ecrases" });
  await add("ligne-inseree-avant-entete.xlsx", "structure", "a_decider",
    "une ligne inseree avant l'en-tete : l'en-tete est en ligne 4, pas 3", base, { ligneAvantEntete: true });
  await add("ligne-d-aide-supprimee.xlsx", "structure", "a_decider",
    "ligne d'aide (ligne 4) supprimee : la premiere donnee est juste sous l'en-tete", base, { sansLigneAide: true, exemples: "supprimes" });
  await add("lignes-vides-intercalees.xlsx", "structure", "a_decider",
    "lignes vides entre les lignes de donnees", base, { lignesVidesIntercalees: true });
  await add("onglet-renomme.xlsx", "structure", "fichier_rejete",
    "l'onglet 'Affectations' a ete renomme : les donnees ne sont plus la ou on les attend", base, { nomOngletAffectations: "Affectations (2)" });
  await add("entete-renomme.xlsx", "structure", "fichier_rejete",
    "en-tete retape : 'unite' au lieu de 'code_etablissement'", base, { entete: ["annee_scolaire", "unite", ...COLONNES.slice(2)] });
  // --- valeurs collees (la validation ne protege pas ce qu'on colle)
  await add("dates-en-texte.xlsx", "valeurs_collees", "a_decider",
    "dates collees comme TEXTE (07/09/2026 et 2026-09-07) et non comme dates Excel",
    mod((c, i) => (i === 0 ? avec(c, C.debut, "07/09/2026") : i === 1 ? avec(c, C.debut, "2026-09-07") : i === 2 ? avec(c, C.fin, "30/01/2027") : c)));
  await add("annee-hors-liste.xlsx", "valeurs_collees", "annee_scolaire_inconnue",
    "annee_scolaire 2025-2026 collee (la liste n'autorise que 2026-2027) : motif PROPOSE, absent de la liste du directeur de projet",
    mod((c, i) => (i === 1 ? avec(c, C.annee, "2025-2026") : c)));
  await add("espaces-insecables-colles.xlsx", "valeurs_collees", "aucun",
    "libelle d'unite colle : espace insecable devant, au milieu et en fin (doit se resoudre)",
    mod((c) => avec(c, C.unite, `${NBSP}ECOLE${NBSP}LAAYOUNE_PRIMAIRE${NBSP}`)));
  await add("espaces-de-fin-et-tabulation.xlsx", "valeurs_collees", "aucun",
    "espace de fin puis tabulation de fin dans la cellule d'unite, une ligne sur deux",
    mod((c, i) => avec(c, C.unite, i % 2 ? `${lib}\t` : `${lib} `)));
  // --- hors zone validee / refait a la main
  await add("lignes-hors-zone-validee.xlsx", "hors_zone_validee", "unite_inconnue",
    "lignes ecrites bien sous la zone validee (ligne 604), cellule d'unite vide : jamais validees par la liste",
    base, { horsZone: de(A, 2).map((c) => avec([...c], C.unite, null)) });
  await add("fichier-refait-a-la-main-faute.xlsx", "refait_a_la_main", "unite_inconnue",
    "faute de frappe sur le cycle : ECOLE LAAYOUNE_PRIMAIR", mod((c) => avec(c, C.unite, "ECOLE LAAYOUNE_PRIMAIR")));
  await add("fichier-refait-a-la-main-minuscules.xlsx", "refait_a_la_main", "aucun",
    "libelle retape en minuscules avec accent (variante typographique, doit se resoudre)", mod((c) => avec(c, C.unite, "école Laayoune_Primaire")));
  await add("code-applicatif-colle.xlsx", "refait_a_la_main", "unite_inconnue",
    "code applicatif de l'application colle a la place du libelle du canevas", mod((c) => avec(c, C.unite, A)));
  await add("el-jadida-avec-souligne.xlsx", "refait_a_la_main", "unite_inconnue",
    "EL_JADIDA au lieu de ELJADIDA : orthographe qui n'est PAS celle du canevas",
    mod((c) => avec(c, C.unite, "ECOLE EL_JADIDA_PRIMAIRE"), de("EL_JADIDA-PRIMAIRE", 4)));
  await add("deux-etablissements-dans-un-fichier.xlsx", "unites_multiples", "aucun",
    "deux unites valides dans un fichier : pas un invariant technique, le controle de perimetre decide", [...de(A, 3), ...de(B, 3)]);
  // --- UN fichier par motif de quarantaine, une seule anomalie chacun
  await add("motif-matricule-vide.xlsx", "motif", "matricule_vide", "matricule_enseignant vide sur la 3e ligne",
    mod((c, i) => (i === 2 ? avec(c, C.matricule, null) : c)));
  await add("motif-matricule-inconnu.xlsx", "motif", "matricule_inconnu",
    "matricule absent du referentiel enseignants (FICT-99-999) sur la 3e ligne", mod((c, i) => (i === 2 ? avec(c, C.matricule, "FICT-99-999") : c)));
  await add("motif-discipline-non-reconnue.xlsx", "motif", "discipline_non_reconnue",
    "discipline hors liste (Physique) sur la 2e ligne", mod((c, i) => (i === 1 ? avec(c, C.discipline, "Physique") : c)));
  await add("motif-classe-inexistante.xlsx", "motif", "classe_inexistante",
    "code_classe qui n'existe pas dans l'unite (4AP-Q) sur la 4e ligne", mod((c, i) => (i === 3 ? avec(avec(c, C.classe, "4AP-Q"), C.niveau, "4AP") : c)));
  await add("motif-niveau-incoherent-avec-le-cycle.xlsx", "motif", "niveau_incoherent_avec_le_cycle",
    "niveau 2BAC dans une unite primaire (5e ligne)", mod((c, i) => (i === 4 ? avec(c, C.niveau, "2BAC") : c)));
  await add("motif-niveau-incoherent-avec-la-classe.xlsx", "motif", "niveau_incoherent_avec_la_classe",
    "niveau saisi different du niveau de la classe (cycle pourtant coherent), 2e ligne",
    mod((c, i) => (i === 1 ? avec(c, C.niveau, c[C.niveau] === "4AP" ? "5AP" : "4AP") : c)));
  await add("avertissement-nom-different-du-referentiel.xlsx", "avertissement", "avertissement:nom_different_du_referentiel",
    "nom different du referentiel pour un matricule valide (2e ligne) : le fichier PASSE, la ligne est signalee",
    mod((c, i) => (i === 1 ? avec(c, C.nom, "AUTRE PERSONNE") : c)));
  await add("motif-dates-incoherentes.xlsx", "motif", "dates_incoherentes", "date_fin anterieure a date_debut (1re ligne)",
    mod((c, i) => (i === 0 ? avec(avec(c, C.debut, jour("2027-06-30")), C.fin, jour("2026-09-07")) : c)));
  await add("motif-ligne-incomplete.xlsx", "motif", "ligne_incomplete", "discipline et code_classe non renseignes (2e ligne)",
    mod((c, i) => (i === 1 ? avec(avec(c, C.discipline, null), C.classe, null) : c)));
  await add("motif-doublon-dans-le-fichier.xlsx", "motif", "doublon_dans_le_fichier",
    "meme cle naturelle (matricule + classe + discipline + annee) deux fois, dates differentes",
    [...base, avec(avec([...base[0]], C.debut, jour("2027-01-04")), C.fin, jour("2027-06-30"))]);
  return sortie;
}
