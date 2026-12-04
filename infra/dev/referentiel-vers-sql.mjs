// Aide de infra/dev/charger-referentiel.sh : lit le fichier referentiel via l'ADAPTATEUR (le seul a connaitre le format),
// puis ecrit sur la sortie standard le SQL qui appelle load_teacher_referentiel sous l'identite de l'administrateur.
// Refuse (code 1, rien ecrit) si l'adaptateur signale une erreur : jamais de chargement partiel.
// Usage : node infra/dev/referentiel-vers-sql.mjs <fichier.csv> <uuid-administrateur>
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import ts from "typescript";

// L'adaptateur reste en TypeScript (seule source du format) : transpile en memoire, sans fichier intermediaire.
const source = readFileSync(new URL("../../src/referentiel/adaptateur.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { lireProvisoire } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

const [, , fichier, uid] = process.argv;
if (!fichier || !/^[0-9a-f-]{36}$/.test(uid ?? "")) {
  console.error("usage : referentiel-vers-sql.mjs <fichier.csv> <uuid>");
  process.exit(2);
}
const r = lireProvisoire(readFileSync(fichier, "utf8"));
if (r.erreurs.length) {
  for (const e of r.erreurs.slice(0, 20)) console.error(`ligne ${e.ligne} : ${e.message}`);
  process.exit(1);
}
const json = JSON.stringify(r.lignes);
const tag = "j" + randomBytes(8).toString("hex");
if (json.includes(`$${tag}$`)) process.exit(3);
process.stdout.write(
  `BEGIN;\nSELECT set_config('app.current_user_id', '${uid}', true);\n` +
    `SELECT load_teacher_referentiel($${tag}$${json}$${tag}$::jsonb);\nCOMMIT;\n`
);
