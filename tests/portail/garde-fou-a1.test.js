/*
 * Garde-fou A1 sur le portail : "pg" ne doit etre importe que dans src/data-access.
 *
 * Trou constate le 03/12/2026 : `npm run lint` (eslint src) ne couvrait pas
 * portail/src ; un import de "pg" y passait. Cette suite empeche le retour :
 *  1. les fichiers TEMOINS (.ts et .svelte, qui importent pg a dessein) font ECHOUER
 *     le lint quand on les vise explicitement ;
 *  2. TEMOIN POSITIF : un fichier propre passe, et `npm run lint` passe sur le depot
 *     tel quel (sinon un echec pourrait venir d'une config cassee) ;
 *  3. le script OFFICIEL `npm run lint` echoue des qu'un fichier .ts ou .svelte de
 *     portail/src importe pg (fichiers temporaires, supprimes ensuite).
 */
import { describe, it, expect, afterAll, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { writeFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";

// Chaque test lance un vrai ESLint (3 a 7 s, davantage a froid ou sur un runner charge) : les 5 s par defaut de Vitest le font echouer pour rien.
vi.setConfig({ testTimeout: 30_000 });

const RACINE = process.cwd();
const ESLINT = join(RACINE, "node_modules", "eslint", "bin", "eslint.js");
const TEMOIN_TS = "portail/src/lib/server/temoin-a1-pg.temoin.ts";
const TEMOIN_SVELTE = "portail/src/lib/server/temoin-a1-pg.temoin.svelte";
const MESSAGE_A1 = "Acces DB direct interdit hors de src/data-access (A1)";

const eslint = (...args) => spawnSync(process.execPath, [ESLINT, ...args], { cwd: RACINE, encoding: "utf8" });
const npmLint = () => spawnSync("npm run -s lint", { cwd: RACINE, encoding: "utf8", shell: true });

const temporaires = [];
afterAll(() => {
  for (const f of temporaires) rmSync(join(RACINE, f), { force: true });
});

describe("A1 - le lint couvre portail/src (.ts et .svelte)", () => {
  it("les fichiers temoins existent", () => {
    expect(existsSync(join(RACINE, TEMOIN_TS))).toBe(true);
    expect(existsSync(join(RACINE, TEMOIN_SVELTE))).toBe(true);
  });

  it.each([TEMOIN_TS, TEMOIN_SVELTE])("le lint ECHOUE sur le temoin %s", (fichier) => {
    const r = eslint("--no-ignore", fichier);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain(MESSAGE_A1);
  });

  it("temoin positif : un fichier propre du portail passe le lint explicite", () => {
    const r = eslint("--no-ignore", "portail/src/lib/server/env.ts", "portail/src/routes/+page.svelte");
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });

  it("temoin positif : `npm run lint` passe sur le depot tel quel (les temoins en sont exclus)", () => {
    const r = npmLint();
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });

  it("le script OFFICIEL `npm run lint` echoue si un .ts de portail/src importe pg", () => {
    const f = `portail/src/lib/server/zz-essai-a1-${process.pid}.ts`;
    temporaires.push(f);
    writeFileSync(join(RACINE, f), 'import { Pool } from "pg";\nexport const p = Pool;\n');
    const r = npmLint();
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toContain(MESSAGE_A1);
    rmSync(join(RACINE, f), { force: true });
  }, 60_000);

  it("le script OFFICIEL `npm run lint` echoue si un .svelte de portail/src importe pg", () => {
    const f = `portail/src/lib/zz-essai-a1-${process.pid}.svelte`;
    temporaires.push(f);
    writeFileSync(join(RACINE, f), '<script lang="ts">\n  import { Pool } from "pg";\n  const p = Pool;\n</script>\n<p>{p.name}</p>\n');
    const r = npmLint();
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toContain(MESSAGE_A1);
    rmSync(join(RACINE, f), { force: true });
  }, 60_000);
});
