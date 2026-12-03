/*
 * Canevas d'affectations enseignant-classe-matiere.
 *
 * !! FORMAT PROVISOIRE !! Le canevas reellement envoye aux directeurs n'est
 * pas dans le depot : colonnes, ordre, separateur et libelles ci-dessous
 * sont une hypothese, SAUF la colonne d'unite (code_etablissement, voir plus bas).
 * Tout le format est isole dans CE fichier ; remplacer COLONNES et SEPARATEUR
 * des que le modele reel est fourni.
 * Adresses en @exemple.invalid (domaine reserve, RFC 2606) : aucune boite reelle.
 */
import type { Assignment } from "./generate";

export const SEPARATEUR = ";";
// Seule la colonne d'unite est CONFIRMEE (directeur de projet, 03/12/2026) : elle s'appelle
// code_etablissement. Son rang reel dans le canevas est la colonne 2 ; ici elle reste en tete
// (le reste des colonnes est hypothetique : ne pas inventer un rang 1 qui n'est pas connu).
export const COLONNES = ["code_etablissement", "niveau", "classe", "matiere", "enseignant", "email"] as const;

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

const esc = (v: string) => (/[;,"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Cellules deja au format fichier (premiere = libelle d'unite deja choisi). */
export function lignesCsv(entete: readonly string[], cellules: string[][], sep = SEPARATEUR, bom = true): string {
  const lines = [entete.join(sep), ...cellules.map((c) => c.map(esc).join(sep))];
  return (bom ? "﻿" : "") + lines.join("\r\n") + "\r\n";
}

export function toCsv(rows: Assignment[]): string {
  return lignesCsv(
    COLONNES,
    rows.map((r) => [libelleCanevas(r.unit), r.level, r.className, r.subject, r.teacher, r.email])
  );
}

export interface FichierReconstruit {
  fichier: string;
  cas: string;
  description: string;
  contenu: string;
}

/*
 * FICHIERS RECONSTRUITS : le mode de defaillance reel (le directeur choisit dans une liste
 * deroulante, il ne tape pas). Valeurs collees depuis un autre classeur, lignes hors zone
 * validee, fichier refait a la main. Aucun resultat attendu n'est ecrit ici : les regles de
 * rejet/quarantaine sont celles de l'import, pas du generateur.
 */
export function fichiersReconstruits(rows: Assignment[]): FichierReconstruit[] {
  const A = "LAAYOUNE-PRIMAIRE";
  const B = "SAFI-LYCEE";
  const de = (u: string, n: number) => rows.filter((r) => r.unit === u).slice(0, n);
  const cellules = (rs: Assignment[], unite: (r: Assignment, i: number) => string) =>
    rs.map((r, i) => [unite(r, i), r.level, r.className, r.subject, r.teacher, r.email]);
  const base = de(A, 6);
  const lib = libelleCanevas(A);
  const NBSP = " ";
  const mk = (fichier: string, cas: string, description: string, contenu: string): FichierReconstruit => ({ fichier, cas, description, contenu });
  return [
    mk("espaces-insecables-colles.csv", "valeurs_collees", "libelle colle depuis un autre classeur : espace insecable devant, au milieu et en fin",
      lignesCsv(COLONNES, cellules(base, () => `${NBSP}ECOLE${NBSP}LAAYOUNE_PRIMAIRE${NBSP}`))),
    mk("espaces-de-fin-et-tabulation.csv", "valeurs_collees", "espace de fin puis tabulation de fin dans la cellule d'unite, une ligne sur deux",
      lignesCsv(COLONNES, cellules(base, (_r, i) => (i % 2 ? `${lib}\t` : `${lib} `)))),
    mk("bom-dans-la-cellule.csv", "valeurs_collees", "BOM (U+FEFF) colle devant le libelle de la premiere ligne de donnees",
      lignesCsv(COLONNES, cellules(base, (_r, i) => (i === 0 ? "﻿" + lib : lib)))),
    mk("lignes-hors-zone-validee.csv", "hors_zone_validee", "lignes ajoutees sous la zone validee : cellule d'unite vide, puis cellule d'espaces",
      lignesCsv(COLONNES, [...cellules(base, () => lib), ...cellules(de(A, 2), (_r, i) => (i ? "   " : ""))])),
    mk("fichier-refait-a-la-main-faute.csv", "refait_a_la_main", "faute de frappe sur le cycle : ECOLE LAAYOUNE_PRIMAIR",
      lignesCsv(COLONNES, cellules(base, () => "ECOLE LAAYOUNE_PRIMAIR"))),
    mk("fichier-refait-a-la-main-minuscules.csv", "refait_a_la_main", "libelle retape en minuscules avec accent : école Laayoune_Primaire (variante typographique)",
      lignesCsv(COLONNES, cellules(base, () => "école Laayoune_Primaire"))),
    mk("code-applicatif-colle.csv", "refait_a_la_main", "code applicatif de l'application colle a la place du libelle du canevas",
      lignesCsv(COLONNES, cellules(base, () => A))),
    mk("el-jadida-avec-souligne.csv", "refait_a_la_main", "EL_JADIDA au lieu de ELJADIDA : orthographe qui n'est PAS celle du canevas",
      lignesCsv(COLONNES, cellules(de("EL_JADIDA-PRIMAIRE", 4), () => "ECOLE EL_JADIDA_PRIMAIRE"))),
    mk("deux-etablissements-dans-un-fichier.csv", "unite_multiple", "deux unites valides dans un meme fichier (le canevas en prevoit une seule par fichier)",
      lignesCsv(COLONNES, [...cellules(de(A, 3), () => lib), ...cellules(de(B, 3), () => libelleCanevas(B))])),
    mk("unite-valide-autre-que-attendue.csv", "hors_perimetre", "fichier d'une seule unite valide, mais d'une AUTRE unite que celle de l'envoyeur suppose",
      lignesCsv(COLONNES, cellules(de(B, 4), () => libelleCanevas(B)))),
    mk("enregistre-par-un-tableur-virgules.csv", "refait_a_la_main", "reenregistre par un tableur : separateur virgule et sans BOM",
      lignesCsv(COLONNES, cellules(base, () => lib), ",", false)),
    mk("entete-renomme.csv", "refait_a_la_main", "en-tete retape : 'unite' au lieu de 'code_etablissement'",
      lignesCsv(["unite", ...COLONNES.slice(1)], cellules(base, () => lib))),
  ];
}
