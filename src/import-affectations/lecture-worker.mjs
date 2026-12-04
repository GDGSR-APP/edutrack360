// Worker de lecture du classeur (voir lecteur.ts). Fichier .mjs volontairement minuscule et sans logique metier :
// il tourne sous resourceLimits (memoire) et un delai poses par l'appelant ; s'il depasse, il est tue.
// Ne lit QUE l'onglet demande (readSheet par nom) ; l'indice de ligne du tableau rendu + 1 = numero de ligne Excel
// (read-excel-file comble les lignes vides a partir de l'attribut r de chaque <row>).
import { parentPort, workerData } from "node:worker_threads";
import { readSheet } from "read-excel-file/node";

const classer = (e) => {
  const nom = (e && (e.name || (e.constructor && e.constructor.name))) || "";
  if (nom === "SheetNotFoundError") return "onglet_absent";
  if (nom === "InvalidInputError" || nom === "InvalidSpreadsheetError" || nom === "UnzipError") return "xlsx_invalide";
  return "lecture";
};

try {
  const rows = await readSheet(Buffer.from(workerData.octets), workerData.onglet);
  if (rows.length > workerData.maxLignes) {
    parentPort.postMessage({ erreur: { code: "trop_de_lignes", message: `plus de ${workerData.maxLignes} lignes` } });
  } else {
    parentPort.postMessage({ rows });
  }
} catch (e) {
  parentPort.postMessage({ erreur: { code: classer(e), message: String((e && e.message) || e).slice(0, 200) } });
}
