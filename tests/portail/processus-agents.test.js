/*
 * Processus de travail des agents : forme des fichiers qui le portent. Tests STATIQUES (lecture de fichiers), sans base ni navigateur.
 * Ce fichier est sous tests/portail/ parce que la CI n'execute que tests/deny, tests/auth et tests/portail : un test place ailleurs ne tournerait pas.
 *
 *  - AGENTS.md : 120 lignes au plus ; il garde les regles critiques et les trois controles (noms de scripts verifies dans package.json) ;
 *  - CLAUDE.md : exactement `@AGENTS.md` ;
 *  - HANDOFF.md : 80 lignes au plus, les 7 titres fixes dans l'ordre ;
 *  - modele de pull request : les cases exigees ; modele d'issue : les 8 sections.
 * NON TESTE : le contenu juste de HANDOFF.md (etat reel du projet) ; c'est une revue humaine.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const RACINE = process.cwd();
const lire = (...p) => readFileSync(join(RACINE, ...p), "utf8").replace(/\r\n/g, "\n");
/** Nombre de lignes comme `wc -l` : une fin de fichier terminee par un saut de ligne ne compte pas pour une ligne de plus. */
const lignes = (texte) => texte.replace(/\n$/, "").split("\n").length;
const titres = (texte) => [...texte.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());

const AGENTS = lire("AGENTS.md");
const HANDOFF = lire("HANDOFF.md");
const PR = lire(".github", "pull_request_template.md");
const ISSUE = lire(".github", "ISSUE_TEMPLATE", "tache.md");
const SCRIPTS = JSON.parse(lire("package.json")).scripts;

describe("AGENTS.md et CLAUDE.md", () => {
  it("AGENTS.md : 120 lignes au plus", () => {
    expect(lignes(AGENTS)).toBeLessThanOrEqual(120);
  });
  it("CLAUDE.md : exactement la ligne `@AGENTS.md`", () => {
    expect(lire("CLAUDE.md").trim()).toBe("@AGENTS.md");
    expect(lignes(lire("CLAUDE.md"))).toBe(1);
  });
  it("les regles critiques sont toujours la : quatre regles, PROVISOIRE, acces et jeton, aucune donnee reelle, rapport d'ouverture", () => {
    for (const motif of [
      /X unites sur 13/, /eleves a surveiller/, /Jamais "a risque"/, /PROVISOIRE/, /gh auth status/, /GDGSR-APP/, /403/,
      /jeton d'un autre compte/, /Aucune donnee reelle/, /branche poussee/, /dernier commit/, /CI \(lancee, resultat/,
    ]) expect(AGENTS, String(motif)).toMatch(motif);
  });
  it("le processus est decrit : demarrage (AGENTS puis HANDOFF puis issue), une tache = une issue = une branche = une PR, jamais sur main, definition de termine", () => {
    expect(AGENTS).toMatch(/AGENTS\.md.*HANDOFF\.md.*issue/s);
    expect(AGENTS).toMatch(/une issue = une branche = une PR/i);
    expect(AGENTS).toMatch(/Jamais de commit direct sur `main`/);
    expect(AGENTS).toMatch(/Definition de termine/);
    expect(AGENTS).toMatch(/DEUX themes/);
    expect(AGENTS).toMatch(/DERNIER commit de la tache/);
  });
  it("session forgee : AGENTS.md renvoie au document de regle (qui existe) et reprend ses conditions ; l'ancienne interdiction absolue a disparu", () => {
    expect(AGENTS).toContain("docs/dev/regle-sessions-forgees.md");
    expect(existsSync(join(RACINE, "docs", "dev", "regle-sessions-forgees.md"))).toBe(true);
    for (const motif of [/Session forgee/, /portail de DEVELOPPEMENT/, /compte FICTIF/, /annonce/, /accord explicite du directeur de projet pour CHAQUE usage/, /Jamais en production/, /Ne jamais lire ni afficher le secret de session/])
      expect(AGENTS, String(motif)).toMatch(motif);
    expect(AGENTS).not.toMatch(/ne forge JAMAIS de session|jamais forger/i);
    expect(HANDOFF).toContain("docs/dev/regle-sessions-forgees.md");
    expect(HANDOFF).not.toMatch(/ne jamais forger de session/i);
  });
  it("les trois controles citent des scripts npm qui EXISTENT dans package.json (pas de pnpm)", () => {
    const commandes = { lint: "npm run lint", typecheck: "npm run typecheck", "typecheck:portail": "npm run typecheck:portail", test: "npm test" };
    for (const [nom, commande] of Object.entries(commandes)) {
      expect(AGENTS, nom).toContain(commande);
      expect(SCRIPTS[nom], `script « ${nom} » absent de package.json`).toBeTruthy();
    }
    expect(AGENTS).not.toMatch(/pnpm\s+(run|i|install|test|lint)/);
  });
});

describe("HANDOFF.md", () => {
  const ATTENDUS = ["Reprise en 5 lignes", "Tâche en cours", "Fait", "Reste à faire", "Décisions en attente du directeur de projet", "Pièges et interdits", "Commandes utiles"];
  it("80 lignes au plus", () => {
    expect(lignes(HANDOFF)).toBeLessThanOrEqual(80);
  });
  it("les 7 titres fixes sont presents, dans l'ordre, et il n'y en a pas d'autre", () => {
    expect(titres(HANDOFF)).toEqual(ATTENDUS);
  });
  it("aucune section n'est vide", () => {
    const parties = HANDOFF.split(/^## .+$/m).slice(1);
    expect(parties).toHaveLength(7);
    for (const p of parties) expect(p.trim().length).toBeGreaterThan(20);
  });
});

describe("modele de pull request", () => {
  it("contient le lien d'issue et les cases exigees", () => {
    expect(PR).toMatch(/Closes #/);
    for (const motif of [
      /- \[ \] `npm run lint`/, /- \[ \] `npm run typecheck` \(tsc\) et `npm run typecheck:portail`/, /- \[ \] `npm test`/, /- \[ \] CI verte/,
      /DEUX themes par le directeur de projet/, /Ce qui n'a PAS ete verifie/, /- \[ \] `HANDOFF\.md` mis a jour/, /Aucun secret, aucune donnee reelle, aucun contenu de gouvernance/, /Limites connues/,
    ]) expect(PR, String(motif)).toMatch(motif);
  });
});

describe("modele d'issue de tache", () => {
  const SECTIONS = ["Contexte", "Objectif", "Criteres d'acceptation", "Perimetre (fichiers autorises et interdits)", "Contraintes", "Tests attendus", "Procedure de verification a l'oeil", "Dependances"];
  it("les 8 sections sont presentes, dans l'ordre", () => {
    expect(titres(ISSUE)).toEqual(SECTIONS);
  });
  it("l'en-tete GitHub est valide : nom, description et etiquette type:tache", () => {
    const entete = /^---\n([\s\S]*?)\n---\n/.exec(ISSUE);
    expect(entete, "en-tete YAML absent").not.toBeNull();
    expect(entete[1]).toMatch(/^name: .+/m);
    expect(entete[1]).toMatch(/^about: .+/m);
    expect(entete[1]).toMatch(/^labels: type:tache$/m);
  });
});
