// Affiche, un par ligne, les libelles d'etablissement DISTINCTS reellement ecrits dans les classeurs fictifs
// (colonne code_etablissement), lus par le MEME analyseur que l'ecran /admin/import. Lecture seule.
// Appele par infra/dev/verifier-donnees.sh : on controle ce que les directeurs enverront, pas une liste recopiee.
//   node infra/dev/libelles-canevas.mjs [dossier]   (defaut : infra/dev/sortie/affectations)
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "vite";

// les sources TypeScript importent sans extension : on les charge par le serveur de transformation de vite (deja une dependance du depot)
const vite = await createServer({ root: process.cwd(), logLevel: "silent", appType: "custom", server: { middlewareMode: true }, configFile: false });
const { analyserClasseur } = await vite.ssrLoadModule("/src/import-affectations/analyseur.ts");

const dossier = (process.argv[2] ?? "infra/dev/sortie/affectations").replace(/\/?$/, "/");
const libelles = new Set();
for (const f of readdirSync(dossier).filter((x) => x.endsWith(".xlsx"))) {
  for (const l of (await analyserClasseur(readFileSync(dossier + f), { cheminWorker: resolve("src/import-affectations/lecture-worker.mjs") })).lignes) libelles.add(l.unite);
}
console.log([...libelles].sort().join("\n"));
await vite.close();
