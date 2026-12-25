/*
 * Lot S : blocs collants de EditeurFiche en mode direct (fiche brouillon).
 * Defaut corrige : .etat (sticky, top: 0, ~34 px) et .chronos (sticky, top: 3rem = 48 px en dur) laissaient un espace entre eux, et .chronos (~280 px)
 * restait colle sur petit ecran.
 *
 * Ce que ces tests figent : (1) STATIQUE : plus aucun decalage code en dur, aucun .chronos collant seul, le collant de grand ecran est conditionne par
 * des requetes de media (largeur >= 48rem ET hauteur >= 42rem) et plafonne a 25 vh ; (2) RENDU SERVEUR : la barre d'etat et le bloc des chronometres
 * sont toujours la, dans le meme ordre, et l'ordre du balisage (donc de lecture et de tabulation) est celui d'avant.
 *
 * NON TESTE : le comportement VISUEL reel (hauteur mesuree, defilement, zoom). Aucun navigateur ici : voir la procedure manuelle du rapport.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const PORTAIL = join(process.cwd(), "portail");
const FICHIER = join(PORTAIL, "src", "lib", "EditeurFiche.svelte");
const source = readFileSync(FICHIER, "utf8");
const style = /<style>([\s\S]*?)<\/style>/.exec(source)[1];
const sansCommentaires = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

describe("EditeurFiche : analyse statique du bloc <style>", () => {
  const css = sansCommentaires(style);
  /** Blocs @media a part, puis le CSS « a plat » (hors @media) pour raisonner separement. */
  const media = [...css.matchAll(/@media\s*([^{]+)\{([\s\S]*?\})\s*\}/g)].map((m) => ({ condition: m[1].trim(), corps: m[2] }));
  const hors = css.replace(/@media\s*[^{]+\{[\s\S]*?\}\s*\}/g, "");

  it("plus de « top: 3rem » (hauteur supposee de la barre d'etat)", () => {
    expect(style).not.toMatch(/top:\s*3rem/);
  });
  it("aucune regle .chronos n'est collante, avec ou sans decalage", () => {
    for (const bloc of [hors, ...media.map((m) => m.corps)]) {
      for (const regle of bloc.matchAll(/(^|\})\s*([^{}]*\.chronos[^{}]*)\{([^}]*)\}/g)) expect(regle[3], regle[2]).not.toMatch(/position\s*:\s*(sticky|fixed)/);
    }
  });
  it("aucun decalage de collant autre que 0 (aucun « top » code en dur entre les blocs)", () => {
    for (const regle of css.matchAll(/\{([^{}]*position\s*:\s*sticky[^{}]*)\}/g)) {
      const top = /\btop\s*:\s*([^;}]+)/.exec(regle[1]);
      expect(top, "un bloc collant doit fixer top").not.toBeNull();
      expect(top[1].trim()).toBe("0");
    }
  });
  it("la barre d'etat reste collante en haut en toutes circonstances (top: 0, hors @media)", () => {
    expect(hors).toMatch(/\.etat\s*\{[^}]*position\s*:\s*sticky[^}]*top\s*:\s*0\b/);
  });
  it("le collant de grand ecran est reserve a largeur >= 48rem ET hauteur >= 42rem, plafonne a 25vh, avec defilement interne (rien de masque)", () => {
    expect(media).toHaveLength(1);
    expect(media[0].condition).toMatch(/min-width:\s*48rem/);
    expect(media[0].condition).toMatch(/min-height:\s*42rem/);
    expect(media[0].corps).toMatch(/\.collant:not\(\.avis\)\s*\{[^}]*position\s*:\s*sticky/);
    expect(media[0].corps).toMatch(/max-height\s*:\s*25vh/);
    expect(media[0].corps).toMatch(/overflow-y\s*:\s*auto/);
    // hors de cette condition, l'enveloppe est transparente : la barre d'etat colle a la section entiere, les chronometres defilent
    expect(hors).toMatch(/\.collant\s*\{[^}]*display\s*:\s*contents/);
  });
  it("AVIS : rien ne defile a l'interieur ni ne colle quand l'enveloppe porte .avis (sticky, overflow et max-height sont tous sous :not(.avis))", () => {
    const toutes = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].replace(/@media[^{]*$/, "").trim(), corps: m[2] }));
    const collantes = toutes.filter((r) => /\.collant/.test(r.sel) && /overflow|max-height|position\s*:\s*sticky/.test(r.corps));
    expect(collantes.length).toBeGreaterThan(0);
    for (const r of collantes) expect(r.sel, r.corps).toMatch(/:not\(\.avis\)/);
    // la barre d'etat, elle, reste collante (top: 0) meme avec un avis : sa regle de base n'est pas sous :not(.avis)
    expect(hors).toMatch(/\.etat\s*\{[^}]*position\s*:\s*sticky/);
  });
  it("aucune couleur codee en dur nouvelle ni unite en px dans les regles de l'enveloppe", () => {
    const regles = css.match(/\.collant\s*\{[^}]*\}/g) ?? [];
    expect(regles.length).toBeGreaterThan(0);
    for (const r of regles) {
      expect(r).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/);
      expect(r).not.toMatch(/\d\s*px\b/);
    }
  });
});

describe("EditeurFiche : rendu serveur, mode direct", () => {
  let vite;
  beforeAll(async () => {
    if (!existsSync(join(PORTAIL, "node_modules", "vite", "package.json"))) throw new Error("portail/node_modules absent : lancer `npm ci --prefix portail` avant cette suite.");
    const { createServer } = await import(pathToFileURL(join(PORTAIL, "node_modules", "vite", "dist", "node", "index.js")).href);
    vite = await createServer({ root: PORTAIL, appType: "custom", logLevel: "error", server: { middlewareMode: true, watch: null } });
  }, 120_000);
  afterAll(async () => {
    await vite?.close();
  });

  const REF = () => JSON.parse(readFileSync(join(process.cwd(), "docs", "referentiel", "referentiel-gdgsr-v1.json"), "utf8"));
  const FICHE = (mode) => ({
    id: "11111111-1111-4111-8111-111111111111", revision: 1, mode, statut: "brouillon", evaluateur_id: "00000000-0000-4000-8000-000000000001", enseignant: "Enseignant Test A",
    discipline: "Mathématiques", classe: "Classe Test 1", date_seance: "2026-12-16", horaire: "09:30:00", hors_delai: false, reouverture_demandee: false, resultat: null,
    referentiel_version_id: "v-test", effectif_present: null, duree_prevue_s: null, objet: null, duree_seance_s: null, temps_actif_s: null, temps_mort_s: null,
    engages_1: null, engages_2: null, engages_3: null, reussites_sortie: null, mesures: {}, positionnement: {}, faits: {}, notes: [],
  });
  async function rendre(mode, editable = true, referentiel = REF()) {
    const { default: Editeur } = await vite.ssrLoadModule("/src/lib/EditeurFiche.svelte");
    const { render } = await vite.ssrLoadModule("svelte/server");
    return render(Editeur, { props: { o: FICHE(mode), referentiel, editable, userId: "00000000-0000-4000-8000-000000000001" } }).body;
  }
  const position = (html, motif) => html.search(motif);
  const CORPS = /<fieldset[^>]*class="[^"]*\bcorps\b/;

  it("la barre d'etat, le bloc des chronometres et le corps de la fiche sont presents, dans cet ordre ; les deux premiers dans UNE enveloppe collante", async () => {
    const html = await rendre("direct");
    const collant = position(html, /<div class="collant\b/);
    const etat = position(html, /data-testid="etat-enregistrement"/);
    const chronos = position(html, /data-testid="chronos"/);
    const corps = position(html, CORPS);
    expect(collant).toBeGreaterThan(-1);
    expect(etat).toBeGreaterThan(collant);
    expect(chronos).toBeGreaterThan(etat);
    expect(corps).toBeGreaterThan(chronos);
    // l'enveloppe ne contient pas le formulaire : elle se ferme avant le corps
    expect(html.slice(collant, corps)).not.toMatch(/<fieldset/);
    expect((html.match(/class="collant\b/g) ?? []).length).toBe(1);
    expect((html.match(/data-testid="etat-enregistrement"/g) ?? []).length).toBe(1);
    expect((html.match(/data-testid="chronos"/g) ?? []).length).toBe(1);
  });
  it("les trois chronometres, leurs boutons et le declenchement de releve sont toujours rendus (aucune information retiree)", async () => {
    const html = await rendre("direct");
    for (const id of ["chrono-seance", "chrono-actif", "chrono-mort", "declencher-releve"]) expect(html).toContain(`data-testid="${id}"`);
    expect(html).toContain("Démarrer la séance");
    expect(html).toContain("Temps actif et temps mort ne courent jamais ensemble");
  });
  it("AVIS present (mesure inconnue, seul avis rendu cote serveur) : l'avis est rendu en entier, l'enveloppe porte .avis, l'ordre de lecture est conserve", async () => {
    const ref = REF();
    ref.mesures = [...(ref.mesures ?? []), { code: "mesure-fictive-zz", type: "type-inconnu-zz", position: 9999, stockage: "mesures" }];
    const html = await rendre("direct", true, ref);
    const collant = /<div class="collant[^"]*"/.exec(html);
    expect(collant[0]).toMatch(/\bavis\b/);
    const etat = position(html, /data-testid="etat-enregistrement"/);
    const avis = position(html, /Mesures que cet écran ne sait pas afficher/);
    const chronos = position(html, /data-testid="chronos"/);
    const corps = position(html, CORPS);
    expect(avis).toBeGreaterThan(etat);
    expect(chronos).toBeGreaterThan(avis);
    expect(corps).toBeGreaterThan(chronos);
    expect(html).toContain("mesure-fictive-zz : type de mesure inconnu : type-inconnu-zz");
    // lot 3 (issue #15) : l'avis porte maintenant une icone decorative (aria-hidden) avant son corps ; l'assertion exige l'icone, puis le texte en tete du corps
    expect(html).toMatch(/data-etat="mesure-inconnue" role="alert"><svg[^>]*aria-hidden="true"[\s\S]*?<\/svg><!----> <div class="avis-corps[^"]*"><b\b[^>]*>Mesures que cet écran/);
    // aucune zone a defilement interne posee en ligne autour de l'avis, et les chronometres sont toujours la
    expect(html).not.toMatch(/overflow|max-height/);
    expect(html).toContain('data-testid="chrono-seance"');
  });
  it("SANS avis : l'enveloppe ne porte pas .avis", async () => {
    const html = await rendre("direct");
    expect(/<div class="collant[^"]*"/.exec(html)[0]).not.toMatch(/\bavis\b/);
  });
  it("hors mode direct : pas de chronometres, la barre d'etat reste", async () => {
    const html = await rendre("differe");
    expect(html).toContain('data-testid="etat-enregistrement"');
    expect(html).not.toContain('data-testid="chronos"');
  });
  it("l'ordre de tabulation d'avant est conserve : boutons des chronometres, puis declenchement de releve, puis le formulaire", async () => {
    const html = await rendre("direct");
    const demarrer = html.indexOf("Démarrer la séance");
    const releve = html.indexOf("Déclencher un relevé d'engagement");
    expect(demarrer).toBeGreaterThan(-1);
    expect(releve).toBeGreaterThan(demarrer);
    expect(position(html, CORPS)).toBeGreaterThan(releve);
  });
});
