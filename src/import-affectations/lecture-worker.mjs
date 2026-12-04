// Worker de lecture du classeur (voir lecteur.ts). Fichier .mjs volontairement minuscule et sans logique metier :
// il tourne sous resourceLimits (memoire) et un delai poses par l'appelant ; s'il depasse, il est tue.
// Ne lit QUE l'onglet demande (readSheet par nom) ; l'indice de ligne du tableau rendu + 1 = numero de ligne Excel
// (read-excel-file comble les lignes vides a partir de l'attribut r de chaque <row>).
import { parentPort, workerData } from "node:worker_threads";
import { readSheet } from "read-excel-file/node";
import { unzipSync, strFromU8 } from "fflate";

// CONTROLE DE NUMEROTATION (decision du directeur de projet, 04/12/2026) : read-excel-file derive le numero de ligne
// Excel de l'attribut r de chaque <row> ; sans lui il ne comble plus les lignes vides et les numeros deviennent
// FAUX - pire qu'absents : le directeur corrigerait la mauvaise ligne. On refuse donc le fichier si une ligne (ou une
// cellule, meme principe pour les colonnes) de l'onglet lu n'a pas son attribut r. La garde amont ne decompresse
// rien et ne peut pas le voir : le controle vit ici, sous les limites memoire et de delai du worker.
const decoder = (t) => t.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attr = (balise, nom) => {
  for (const m of balise.matchAll(/\s([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    if (m[1] === nom) return decoder(m[2] ?? m[3]);
  }
  return null;
};

function verifierNumerotation(octets, onglet) {
  const wanted = new Set(["xl/workbook.xml", "xl/_rels/workbook.xml.rels"]);
  const base = unzipSync(octets, { filter: (f) => wanted.has(f.name) });
  if (!base["xl/workbook.xml"] || !base["xl/_rels/workbook.xml.rels"]) return { code: "xlsx_invalide", message: "classeur sans workbook.xml" };
  const wb = strFromU8(base["xl/workbook.xml"]);
  const rels = strFromU8(base["xl/_rels/workbook.xml.rels"]);
  const feuille = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((b) => attr(b, "name") === onglet);
  if (!feuille) return { code: "onglet_absent", message: `onglet ${onglet} introuvable` };
  const rid = attr(feuille, "r:id");
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((b) => attr(b, "Id") === rid);
  const cible = rel && attr(rel, "Target");
  if (!cible) return { code: "xlsx_invalide", message: "onglet sans relation" };
  const chemin = cible.startsWith("/") ? cible.slice(1) : "xl/" + cible;
  const f = unzipSync(octets, { filter: (e) => e.name === chemin })[chemin];
  if (!f) return { code: "xlsx_invalide", message: "feuille introuvable dans l'archive" };
  const xml = strFromU8(f);
  for (const m of xml.matchAll(/<row\b[^>]*>/g)) {
    if (!/\sr\s*=/.test(m[0])) return { code: "numerotation_lignes_absente", message: "une ligne de l'onglet n'a pas d'attribut r : les numeros de ligne ne sont pas fiables" };
  }
  for (const m of xml.matchAll(/<c\b[^>]*>/g)) {
    if (!/\sr\s*=/.test(m[0])) return { code: "numerotation_cellules_absente", message: "une cellule de l'onglet n'a pas d'attribut r : les colonnes ne sont pas fiables" };
  }
  return null;
}

const classer = (e) => {
  const nom = (e && (e.name || (e.constructor && e.constructor.name))) || "";
  if (nom === "SheetNotFoundError") return "onglet_absent";
  if (nom === "InvalidInputError" || nom === "InvalidSpreadsheetError" || nom === "UnzipError") return "xlsx_invalide";
  return "lecture";
};

try {
  const refus = verifierNumerotation(workerData.octets, workerData.onglet);
  if (refus) {
    parentPort.postMessage({ erreur: refus });
    process.exit(0);
  }
  const rows = await readSheet(Buffer.from(workerData.octets), workerData.onglet);
  if (rows.length > workerData.maxLignes) {
    parentPort.postMessage({ erreur: { code: "trop_de_lignes", message: `plus de ${workerData.maxLignes} lignes` } });
  } else {
    parentPort.postMessage({ rows });
  }
} catch (e) {
  parentPort.postMessage({ erreur: { code: classer(e), message: String((e && e.message) || e).slice(0, 200) } });
}
