/*
 * GARDE AMONT du lecteur .xlsx (decision du directeur de projet, 04/12/2026).
 *
 * Mesure (comparatif des bibliotheques) : AUCUNE bibliotheque .xlsx ne plafonne la taille
 * decompressee - 200 Mo de blancs (205 Ko zippes) passent partout, et read-excel-file met 83 s a echouer.
 * Cette garde lit le REPERTOIRE CENTRAL du zip, sans rien decompresser, et refuse AVANT que la bibliotheque
 * ne voie les octets : une bombe n'atteint jamais le lecteur.
 *
 * Verifie : taille du fichier envoye, nombre d'entrees, taille decompressee totale et par entree, ratio de
 * compression, chiffrement, methodes, zip64 (refuse : aucun classeur de ce projet n'en a besoin), noms
 * dupliques ou douteux, coherence repertoire central / en-tetes locaux, et CHEVAUCHEMENT des donnees entre
 * entrees (bombe a entrees partageant leurs octets).
 *
 * Limite assumee : un repertoire central qui MENT sur la taille reelle du flux n'est pas detectable sans
 * decompresser. Deuxieme rideau : le lecteur tourne dans un worker avec limite memoire et delai
 * (lecteur.ts).
 */

export interface LimitesArchive {
  /** taille maximale du fichier envoye, en octets */
  tailleFichier: number;
  entrees: number;
  /** somme des tailles decompressees declarees */
  tailleDecompressee: number;
  /** taille decompressee declaree maximale d'UNE entree */
  tailleEntree: number;
  /** rapport decompresse/compresse maximal, applique a partir de `ratioSeuil` octets decompresses */
  ratio: number;
  ratioSeuil: number;
}

/** Valeurs par defaut : un canevas reel pese ~100 Ko zippe, ~1 Mo decompresse (voir tests). */
export const LIMITES_PAR_DEFAUT: LimitesArchive = {
  tailleFichier: 5 * 1024 * 1024,
  entrees: 200,
  tailleDecompressee: 50 * 1024 * 1024,
  tailleEntree: 30 * 1024 * 1024,
  ratio: 200,
  ratioSeuil: 1024 * 1024,
};

export type CodeRefus =
  | "taille_fichier"
  | "pas_un_zip"
  | "zip64"
  | "chiffre"
  | "methode"
  | "trop_d_entrees"
  | "taille_decompressee"
  | "taille_entree"
  | "ratio"
  | "nom_invalide"
  | "nom_duplique"
  | "incoherent"
  | "chevauchement";

export class ArchiveRefusee extends Error {
  constructor(public readonly code: CodeRefus, message: string) {
    super(message);
    this.name = "ArchiveRefusee";
  }
}

const SIG_EOCD = 0x06054b50;
const SIG_CD = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const SENTINELLE_16 = 0xffff;
const SENTINELLE_32 = 0xffffffff;

export interface ResumeArchive {
  entrees: number;
  tailleDecompressee: number;
  tailleFichier: number;
}

export function verifierArchive(octets: Uint8Array, limites: LimitesArchive = LIMITES_PAR_DEFAUT): ResumeArchive {
  const n = octets.length;
  if (n > limites.tailleFichier) throw new ArchiveRefusee("taille_fichier", `fichier trop volumineux (${n} octets, maximum ${limites.tailleFichier})`);
  if (n < 22) throw new ArchiveRefusee("pas_un_zip", "le fichier n'est pas une archive zip (trop court)");
  const v = new DataView(octets.buffer, octets.byteOffset, n);

  // fin de repertoire central : derniere occurrence dans les 65 557 derniers octets
  let eocd = -1;
  for (let i = n - 22; i >= Math.max(0, n - 22 - 0xffff); i--) {
    if (v.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new ArchiveRefusee("pas_un_zip", "le fichier n'est pas une archive zip (fin de repertoire introuvable)");
  const total = v.getUint16(eocd + 10, true);
  const tailleCd = v.getUint32(eocd + 12, true);
  const offsetCd = v.getUint32(eocd + 16, true);
  if (total === SENTINELLE_16 || tailleCd === SENTINELLE_32 || offsetCd === SENTINELLE_32) {
    throw new ArchiveRefusee("zip64", "archive zip64 non acceptee");
  }
  if (total > limites.entrees) throw new ArchiveRefusee("trop_d_entrees", `trop d'entrees dans l'archive (${total}, maximum ${limites.entrees})`);
  if (offsetCd + tailleCd > eocd) throw new ArchiveRefusee("incoherent", "repertoire central incoherent");

  const noms = new Set<string>();
  const plages: Array<[number, number]> = [];
  let somme = 0;
  let sommeCompressee = 0;
  let p = offsetCd;
  for (let k = 0; k < total; k++) {
    if (p + 46 > offsetCd + tailleCd || v.getUint32(p, true) !== SIG_CD) throw new ArchiveRefusee("incoherent", "repertoire central incoherent");
    const flags = v.getUint16(p + 8, true);
    const methode = v.getUint16(p + 10, true);
    const comp = v.getUint32(p + 20, true);
    const decomp = v.getUint32(p + 24, true);
    const lNom = v.getUint16(p + 28, true);
    const lExtra = v.getUint16(p + 30, true);
    const lCommentaire = v.getUint16(p + 32, true);
    const offsetLocal = v.getUint32(p + 42, true);
    if (comp === SENTINELLE_32 || decomp === SENTINELLE_32 || offsetLocal === SENTINELLE_32) throw new ArchiveRefusee("zip64", "archive zip64 non acceptee");
    if (flags & 1) throw new ArchiveRefusee("chiffre", "archive chiffree non acceptee");
    if (methode !== 0 && methode !== 8) throw new ArchiveRefusee("methode", `methode de compression ${methode} non acceptee`);
    if (p + 46 + lNom > offsetCd + tailleCd) throw new ArchiveRefusee("incoherent", "repertoire central incoherent");
    const nom = new TextDecoder("utf-8", { fatal: false }).decode(octets.subarray(p + 46, p + 46 + lNom));
    if (nom.includes("\0") || nom.startsWith("/") || nom.includes("\\") || nom.split("/").includes("..")) {
      throw new ArchiveRefusee("nom_invalide", "nom d'entree invalide dans l'archive");
    }
    if (noms.has(nom)) throw new ArchiveRefusee("nom_duplique", "entree dupliquee dans l'archive");
    noms.add(nom);
    if (decomp > limites.tailleEntree) throw new ArchiveRefusee("taille_entree", `une entree decompressee depasse ${limites.tailleEntree} octets`);
    somme += decomp;
    sommeCompressee += comp;
    if (somme > limites.tailleDecompressee) throw new ArchiveRefusee("taille_decompressee", `taille decompressee declaree superieure a ${limites.tailleDecompressee} octets`);

    // en-tete local : coherence avec le repertoire central, et plage d'octets occupee
    if (offsetLocal + 30 > offsetCd || v.getUint32(offsetLocal, true) !== SIG_LOCAL) throw new ArchiveRefusee("incoherent", "en-tete local introuvable");
    const flagsLocal = v.getUint16(offsetLocal + 6, true);
    const compLocal = v.getUint32(offsetLocal + 18, true);
    const decompLocal = v.getUint32(offsetLocal + 22, true);
    if (!(flagsLocal & 8) && (compLocal !== comp || decompLocal !== decomp)) {
      throw new ArchiveRefusee("incoherent", "tailles de l'en-tete local differentes du repertoire central");
    }
    const finLocal = offsetLocal + 30 + v.getUint16(offsetLocal + 26, true) + v.getUint16(offsetLocal + 28, true) + comp;
    if (finLocal > offsetCd) throw new ArchiveRefusee("incoherent", "donnees d'entree hors de l'archive");
    plages.push([offsetLocal, finLocal]);
    p += 46 + lNom + lExtra + lCommentaire;
  }

  if (somme > limites.ratioSeuil && somme / Math.max(1, sommeCompressee) > limites.ratio) {
    throw new ArchiveRefusee("ratio", `taux de compression suspect (${Math.round(somme / Math.max(1, sommeCompressee))}:1, maximum ${limites.ratio}:1)`);
  }
  plages.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < plages.length; i++) {
    if (plages[i][0] < plages[i - 1][1]) throw new ArchiveRefusee("chevauchement", "entrees dont les donnees se chevauchent");
  }
  return { entrees: total, tailleDecompressee: somme, tailleFichier: n };
}
