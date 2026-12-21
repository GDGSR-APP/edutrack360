/*
 * Lot 1 : conteneur de page commun (.conteneur-page, base.css) et jeton de largeur unique (--et-content-max, tokens.css).
 *
 * Ce que ces tests figent :
 *   1. STATIQUE : UNE seule classe de conteneur, definie une fois, portee par EnTete et par les pages concernees ; UNE seule definition de la
 *      largeur maximale (le jeton) ; aucune largeur maximale ecrite en dur ailleurs.
 *   2. STATIQUE : le conteneur et ses ancetres (html, body, main, la page elle-meme) ne posent NI overflow, NI transform, NI filter, NI contain :
 *      ils casseraient les blocs collants de la fiche en direct (lot S, tests/portail/editeur-blocs-collants.test.js).
 *   3. RENDU SERVEUR (vrai layout racine, donnees fictives) : /, /observations, /observations/[id] et la page d'erreur portent le conteneur ;
 *      un seul <main id="contenu">, un seul <h1>, l'en-tete avant le contenu.
 *   4. CARACTERISATION de /observations/[id] : nominal, erreur de formulaire, refus (403 / 404 de +error.svelte), gardes d'acces des load et actions.
 *
 * Les detecteurs (points 1 et 2) sont eprouves sur des exemples qu'ils DOIVENT refuser (temoin positif). Preuve par injection du defaut dans les
 * vraies sources : voir le rapport du lot (le test echoue quand on ecrit « overflow: hidden » dans .conteneur-page, ou une 2e largeur, puis revient au vert).
 *
 * NON COUVERT : la mise en page reelle (largeurs mesurees, alignement du logo, colonnes du formulaire, zoom) : aucun navigateur ici.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { avecLayout, LAYOUT_CONNECTE } from "./aides-layout.js";

const PORTAIL = join(process.cwd(), "portail");
const SRC = join(PORTAIL, "src");
const rel = (f) => relative(SRC, f).split(sep).join("/");

function fichiers(dossier) {
  const sortie = [];
  for (const nom of readdirSync(dossier)) {
    if (nom === "node_modules") continue;
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) sortie.push(...fichiers(chemin));
    else if (/\.(svelte|css)$/.test(nom)) sortie.push(chemin);
  }
  return sortie;
}
/** CSS d'un fichier : le fichier .css entier, ou la concatenation des blocs <style> d'un .svelte. Commentaires retires. */
function css(chemin) {
  const brut = readFileSync(chemin, "utf8");
  const texte = chemin.endsWith(".css") ? brut : [...brut.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
  return texte.replace(/\/\*[\s\S]*?\*\//g, "");
}
/** Regles « selecteur { corps } », y compris celles imbriquees dans un @media (le corps ne contient jamais d'accolade). */
const regles = (texte) => [...texte.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selecteur: m[1].trim(), corps: m[2] }));

// ------------------------------------------------------------------------------------------------------------------ detecteurs
/** Proprietes qui font de l'element un bloc de contenant ou une zone de defilement : elles neutralisent `position: sticky` des descendants. */
const PROPRIETE_INTERDITE = /(^|[;\s])(overflow(?:-[a-z]+)?|transform|filter|backdrop-filter|contain|container-type|perspective|content-visibility|will-change)\s*:\s*([^;}]+)/g;
function proprietesInterdites(corps) {
  const trouvees = [];
  for (const m of corps.matchAll(PROPRIETE_INTERDITE)) {
    const [, , nom, valeur] = m;
    if (nom === "overflow-wrap") continue; // sans rapport avec le defilement
    if (/^overflow/.test(nom) && /^\s*visible\s*$/.test(valeur)) continue; // `visible` est la valeur par defaut : sans effet
    if (nom === "will-change" && !/transform|filter|contain|perspective|opacity/.test(valeur)) continue;
    trouvees.push(`${nom}: ${valeur.trim()}`);
  }
  return trouvees;
}
/** Selecteurs qui designent le conteneur ou un ancetre de la zone de contenu : html, body, main, :root, #contenu, .conteneur-page, :global(...) de ceux-ci. */
const ANCETRE = /(^|[\s,>+~(])(html|body|main)(?![\w-])|:root|#contenu|\.conteneur-page(?![\w-])|:global\(\s*(html|body|main)\b/;
/** Wrappers de page (ils portent .conteneur-page ET contiennent EditeurFiche ou le contenu de la page). */
const WRAPPERS_DE_PAGE = /(^|[\s,>+~])\.(page|accueil|erreur-page)(?![\w-])/;
function reglesAncetresFautives(texteCss, { avecWrappers = false } = {}) {
  const fautives = [];
  for (const r of regles(texteCss)) {
    if (/^@/.test(r.selecteur)) continue;
    const vise = r.selecteur.split(",").some((s) => ANCETRE.test(s.trim()) || (avecWrappers && WRAPPERS_DE_PAGE.test(s.trim())));
    if (!vise) continue;
    for (const p of proprietesInterdites(r.corps)) fautives.push(`${r.selecteur} { ${p} }`);
  }
  return fautives;
}
/** Largeur maximale ecrite en dur (nombre + unite) sur une propriete de largeur plafonnee, ou calc((100% - ...) / 2) de centrage a la main. */
function largeursEnDur(texteCss) {
  const fautives = [];
  for (const m of texteCss.matchAll(/(^|[;{\s])(max-inline-size|max-width)\s*:\s*([^;}]+)/g)) if (/[0-9.]+\s*(px|rem|em|ch|vw|vh)\b/.test(m[3].replace(/\b100\s*(vw|vh|dvw|dvh)\b/g, ""))) fautives.push(`${m[2]}: ${m[3].trim()}`);
  for (const m of texteCss.matchAll(/calc\(\s*\(\s*100%\s*-[^;}]*/g)) fautives.push(m[0]);
  return fautives;
}

describe("detecteurs du lot 1 (temoins positifs : ils DOIVENT refuser le defaut et laisser passer le reste)", () => {
  it("proprietes interdites : refuse overflow, transform, filter, contain ; laisse passer overflow visible et le reste", () => {
    for (const c of ["overflow: hidden", "overflow-x: auto", "overflow: clip", "overflow: scroll", "transform: translateY(0)", "filter: blur(1px)", "contain: layout", "container-type: inline-size", "backdrop-filter: blur(2px)"]) expect(proprietesInterdites(`color: red; ${c};`), c).toHaveLength(1);
    for (const c of ["overflow: visible", "overflow-wrap: anywhere", "padding-inline: 1px", "transition: color 0.1s", "min-inline-size: 0"]) expect(proprietesInterdites(c), c).toEqual([]);
  });
  it("ancetres : une regle sur body / main / #contenu / .conteneur-page / :global(body) est controlee, une classe quelconque ne l'est pas", () => {
    for (const s of ["body", "html, body", ".x main", "main#contenu", "#contenu", ".conteneur-page", ":global(body)", ":root"]) expect(reglesAncetresFautives(`${s} { overflow: hidden; }`), s).toHaveLength(1);
    expect(reglesAncetresFautives(".carte { overflow: hidden; }")).toEqual([]);
    expect(reglesAncetresFautives(".page { filter: blur(1px); }")).toEqual([]);
    expect(reglesAncetresFautives(".page { filter: blur(1px); }", { avecWrappers: true })).toHaveLength(1);
  });
  it("largeurs en dur : refuse max-width / max-inline-size en nombre + unite et le centrage a la main ; laisse passer un jeton", () => {
    expect(largeursEnDur("a { max-width: 52rem; }")).toHaveLength(1);
    expect(largeursEnDur("a { max-inline-size: 1400px; }")).toHaveLength(1);
    expect(largeursEnDur("a { padding: 0 max(1px, calc((100% - 5px) / 2)); }")).toHaveLength(1);
    expect(largeursEnDur("a { max-inline-size: var(--et-content-max); }")).toEqual([]);
    expect(largeursEnDur("a { max-inline-size: calc(var(--et-content-max) / 2); }")).toEqual([]);
    expect(largeursEnDur("a { max-inline-size: 100%; }")).toEqual([]);
    expect(largeursEnDur("a { max-inline-size: calc(100vw - 2 * var(--et-space-page-margin)); }")).toEqual([]); // borne au viewport (menu), pas une largeur de contenu
    expect(largeursEnDur("a { max-inline-size: 90vw; }")).toHaveLength(1);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 1. un conteneur, un jeton
const TOUS = fichiers(SRC);
const PAGES_DU_LOT = ["lib/EnTete.svelte", "routes/+page.svelte", "routes/+error.svelte", "routes/observations/+page.svelte", "routes/observations/[id]/+page.svelte"];

describe("une seule classe de conteneur, un seul jeton de largeur", () => {
  it("temoin : il y a des fichiers a controler", () => {
    expect(TOUS.length).toBeGreaterThan(8);
    for (const p of [...PAGES_DU_LOT, "lib/styles/base.css", "lib/styles/tokens.css"]) expect(existsSync(join(SRC, p)), p).toBe(true);
  });

  it(".conteneur-page est DEFINIE une seule fois (base.css) et n'est redefinie nulle part", () => {
    const definitions = TOUS.filter((f) => regles(css(f)).some((r) => r.selecteur.split(",").some((s) => /(^|[\s>+~])\.conteneur-page$/.test(s.trim()))));
    expect(definitions.map(rel)).toEqual(["lib/styles/base.css"]);
  });

  it("le conteneur est borne par le jeton : max-inline-size, centrage, marge de page (rien d'ecrit en dur)", () => {
    const r = regles(css(join(SRC, "lib/styles/base.css"))).find((x) => x.selecteur === ".conteneur-page");
    expect(r.corps).toMatch(/max-inline-size\s*:\s*calc\(\s*var\(--et-content-max\)\s*\+\s*2\s*\*\s*var\(--et-space-page-margin\)\s*\)/);
    expect(r.corps).toMatch(/margin-inline\s*:\s*auto/);
    expect(r.corps).toMatch(/padding-inline\s*:\s*var\(--et-space-page-margin\)/);
    expect(r.corps).toMatch(/box-sizing\s*:\s*border-box/);
    expect(largeursEnDur(r.corps)).toEqual([]);
  });

  it("--et-content-max est declare UNE seule fois dans tout le portail (tokens.css, :root), a 87,5rem", () => {
    const declarations = TOUS.flatMap((f) => [...css(f).matchAll(/--et-content-max\s*:\s*([^;]+);/g)].map((m) => ({ f: rel(f), v: m[1].trim() })));
    expect(declarations).toEqual([{ f: "lib/styles/tokens.css", v: "87.5rem" }]);
  });

  it("la marge laterale de page est UN jeton (--et-space-page-margin), declare une fois", () => {
    const declarations = TOUS.flatMap((f) => [...css(f).matchAll(/--et-space-page-margin\s*:\s*([^;]+);/g)].map(() => rel(f)));
    expect(declarations).toEqual(["lib/styles/tokens.css"]);
  });

  it("EnTete et chaque page du lot portent la classe conteneur-page dans leur balisage, hors de leur bloc <style>", () => {
    for (const p of PAGES_DU_LOT) {
      const source = readFileSync(join(SRC, p), "utf8").replace(/<style[^>]*>[\s\S]*?<\/style>/g, "");
      expect(source, p).toMatch(/class="[^"]*\bconteneur-page\b[^"]*"/);
    }
  });

  it("aucune largeur maximale en dur dans le portail (hors tokens.css, EditeurFiche : lots 2 et 3, admin/import : lot 4)", () => {
    const exceptions = new Set(["lib/styles/tokens.css", "lib/EditeurFiche.svelte", "routes/admin/import/+page.svelte"]);
    const fautifs = [];
    for (const f of TOUS) {
      if (exceptions.has(rel(f))) continue;
      for (const l of largeursEnDur(css(f))) fautifs.push(`${rel(f)} : ${l}`);
    }
    expect(fautifs).toEqual([]);
  });

  it("aucune largeur de contenu ecrite en dur dans le balisage (attribut style) des pages du lot", () => {
    for (const p of PAGES_DU_LOT) expect(readFileSync(join(SRC, p), "utf8"), p).not.toMatch(/style="[^"]*(max-width|max-inline-size|width)\s*:/);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 2. rien qui casse le collant
describe("le conteneur et ses ancetres ne posent ni overflow, ni transform, ni filter, ni contain (blocs collants de la fiche en direct)", () => {
  it("aucune regle sur html / body / main / #contenu / .conteneur-page, dans AUCUN fichier de style du portail", () => {
    const fautives = [];
    for (const f of TOUS) for (const r of reglesAncetresFautives(css(f))) fautives.push(`${rel(f)} : ${r}`);
    expect(fautives).toEqual([]);
  });

  it("les wrappers de page qui contiennent EditeurFiche (.page de /observations/[id], .accueil, .erreur-page) n'en posent pas non plus", () => {
    const fautives = [];
    for (const p of PAGES_DU_LOT) for (const r of reglesAncetresFautives(css(join(SRC, p)), { avecWrappers: true })) fautives.push(`${p} : ${r}`);
    expect(fautives).toEqual([]);
  });

  it("le layout racine (+layout.svelte) et app.html : aucun style en ligne ni bloc <style> qui pose ces proprietes", () => {
    const layout = readFileSync(join(SRC, "routes/+layout.svelte"), "utf8");
    expect(layout).not.toMatch(/style\s*=\s*"[^"]*(overflow|transform|filter|contain)/);
    expect(reglesAncetresFautives(css(join(SRC, "routes/+layout.svelte")), { avecWrappers: true })).toEqual([]);
    const app = readFileSync(join(SRC, "app.html"), "utf8");
    for (const m of app.matchAll(/style\s*=\s*"([^"]*)"/g)) expect(proprietesInterdites(m[1]), `app.html : style="${m[1]}"`).toEqual([]);
  });

  it("le layout racine garde UN <main id=\"contenu\"> sans classe ni style", () => {
    const layout = readFileSync(join(SRC, "routes/+layout.svelte"), "utf8").replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!--[\s\S]*?-->/g, "");
    expect(layout.match(/<main\b[^>]*>/g)).toEqual(['<main id="contenu">']);
  });
});

// ------------------------------------------------------------------------------------------------------------------ 3. rendu serveur
const REF = JSON.parse(readFileSync(join(process.cwd(), "docs", "referentiel", "referentiel-gdgsr-v1.json"), "utf8"));
const ID = "11111111-1111-4111-8111-111111111111";
const MOI = "00000000-0000-4000-8000-0000000000a1";
let vite;
// Un seul serveur Vite pour tout le fichier (rendu serveur des vraies pages).
beforeAll(async () => {
  if (!existsSync(join(PORTAIL, "node_modules", "vite", "package.json"))) throw new Error("portail/node_modules absent : lancer `npm ci --prefix portail` avant cette suite.");
  const { createServer } = await import(pathToFileURL(join(PORTAIL, "node_modules", "vite", "dist", "node", "index.js")).href);
  vite = await createServer({ root: PORTAIL, appType: "custom", logLevel: "error", server: { middlewareMode: true, watch: null } });
}, 120_000);
afterAll(async () => {
  await vite?.close();
});

async function rendrePage(chemin, props) {
  const { default: Composant } = await vite.ssrLoadModule(chemin);
  const { render } = await vite.ssrLoadModule("svelte/server");
  return render(Composant, { props }).body;
}
const dansLayout = async (chemin, props) => avecLayout(vite, await rendrePage(chemin, props), LAYOUT_CONNECTE);
const compter = (html, re) => (html.match(re) ?? []).length;
const texte = (html) => html.replace(/<!--.*?-->/gs, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();

const fiche = (extra = {}) => ({
  id: ID, revision: 3, mode: "differe", statut: "brouillon", evaluateur_id: MOI,
  enseignant: "Enseignant Test A", discipline: "Mathématiques", classe: "Classe Test 1", date_seance: "2026-12-16", horaire: "09:30:00",
  hors_delai: false, reouverture_demandee: false, resultat: null, referentiel_version_id: "v-test",
  effectif_present: null, duree_prevue_s: null, objet: null, duree_seance_s: null, temps_actif_s: null, temps_mort_s: null,
  engages_1: null, engages_2: null, engages_3: null, reussites_sortie: null, mesures: {}, positionnement: {}, faits: {}, notes: [],
  ...extra,
});
const VALIDEE = { statut: "valide", resultat: { score: 85, classe: "B" } };
const pageFiche = (o, extra = {}, form = null) => dansLayout("/src/routes/observations/[id]/+page.svelte", { data: { o, referentiel: REF, userId: MOI, mienne: true, peutDecider: false, ...extra }, form });
const OBS = { id: ID, mode: "direct", statut: "brouillon", date_seance: "2026-12-16", horaire: "09:30:00", enseignant: "Enseignant Test A", classe: "Classe Test 1", discipline: "Mathématiques", hors_delai: false, reouverture_demandee: false, mienne: true };
const pageListe = (extra = {}, form = null) => dansLayout("/src/routes/observations/+page.svelte", { data: { observations: [OBS], peutCreer: true, affectations: [{ cle: "a|b|c", libelle: "Enseignant Test A · Mathématiques · 4AP · Classe Test 1" }], aujourdhui: "2026-12-21", ...extra }, form });
const pageErreur = (status) => dansLayout("/src/routes/+error.svelte", { error: { status, message: "message interne qui ne doit jamais s'afficher" } });

/** Structure commune a toute page connectee : en-tete avant le contenu, UN <main id="contenu">, UN <h1>, UN lien d'evitement, le conteneur deux fois (en-tete, contenu). */
function verifierStructure(html, nom) {
  expect(compter(html, /<main\b/g), `${nom} : <main>`).toBe(1);
  expect(compter(html, /<main id="contenu"/g), `${nom} : <main id="contenu">`).toBe(1);
  expect(compter(html, /<h1\b/g), `${nom} : <h1>`).toBe(1);
  expect(compter(html, /class="evitement\b/g), `${nom} : lien d'evitement`).toBe(1);
  const iEvitement = html.indexOf('class="evitement'), iEnTete = html.indexOf("<header"), iMain = html.indexOf("<main");
  expect(iEvitement, `${nom} : evitement avant l'en-tete`).toBeLessThan(iEnTete);
  expect(iEnTete, `${nom} : en-tete avant le contenu`).toBeLessThan(iMain);
  expect(html.slice(iEnTete, html.indexOf("</header>")), `${nom} : en-tete`).toMatch(/class="[^"]*\bconteneur-page\b/);
  expect(html.slice(iMain), `${nom} : contenu`).toMatch(/class="[^"]*\bconteneur-page\b/);
  expect(compter(html, /\bconteneur-page\b/g), `${nom} : un conteneur pour l'en-tete, un pour le contenu`).toBe(2);
}

describe("rendu serveur : le conteneur est pose, la structure ne change pas (vrai layout racine, donnees fictives)", () => {
  it("/observations : liste + formulaire dans le conteneur", async () => {
    const html = await pageListe();
    verifierStructure(html, "/observations");
    expect(html).toContain('data-testid="creation"');
    expect(html).toContain('data-testid="liste"');
  });
  it("/observations : formulaire puis liste (l'un sous l'autre), tous les champs et toutes les colonnes, ordre de lecture inchange", async () => {
    const html = await pageListe();
    expect(html.indexOf('data-testid="creation"')).toBeLessThan(html.indexOf('data-testid="liste"'));
    const entetes = [...html.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => texte(m[1]));
    expect(entetes).toEqual(["Séance", "Enseignant", "Discipline · classe", "Mode", "État", ""]);
    const ordre = ['name="affectation"', 'name="date"', 'name="horaire"', 'name="mode"', "Créer la fiche"].map((m) => html.indexOf(m));
    expect(ordre.every((i) => i > 0)).toBe(true);
    expect([...ordre].sort((a, b) => a - b)).toEqual(ordre);
  });
  it("/observations : etats vide, lecture seule et erreur toujours dits", async () => {
    const vide = await pageListe({ observations: [], affectations: [] });
    verifierStructure(vide, "/observations vide");
    expect(texte(vide)).toContain("Aucune observation.");
    expect(texte(vide)).toContain("Aucune affectation visible dans votre périmètre");
    const lecture = await pageListe({ observations: [], peutCreer: false });
    expect(texte(lecture)).toContain("Aucune fiche n'est visible dans votre périmètre pour l'instant.");
    expect(lecture).not.toContain('data-testid="creation"');
    expect(await pageListe({}, { message: "Message de test." })).toMatch(/class="message erreur[ "][^>]*role="alert"/);
  });
  it("/observations/[id] : brouillon, validee, brouillon d'un autre evaluateur", async () => {
    verifierStructure(await pageFiche(fiche()), "/observations/[id] brouillon");
    verifierStructure(await pageFiche(fiche(VALIDEE)), "/observations/[id] validee");
    verifierStructure(await pageFiche(fiche({ evaluateur_id: "00000000-0000-4000-8000-0000000000b2" }), { mienne: false }), "/observations/[id] autre evaluateur");
  });
  it("accueil connecte : le conteneur est pose, structure inchangee", async () => {
    const data = { connecte: true, unites: [{ code: "U1", name: "Unité Test" }], total: 13, modules: [], theme: "system", retour: "/", environnement: null, donneesFictives: false, refuse: false };
    verifierStructure(await dansLayout("/src/routes/+page.svelte", { data }), "accueil");
  });
  it("page de connexion (non connecte) : INCHANGEE, sans conteneur ni en-tete", async () => {
    const html = await rendrePage("/src/routes/+page.svelte", { data: { connecte: false, unites: [], total: 13, modules: [], theme: "system", retour: "/", environnement: null, donneesFictives: false, refuse: false } });
    expect(html).not.toContain("conteneur-page");
    expect(compter(html, /<h1\b/g)).toBe(1);
    expect(texte(html)).toContain("Mieux suivre pour mieux accompagner.");
  });
  it("EnTete : le logo est dans le conteneur ; menu de theme et deconnexion presents", async () => {
    const html = await pageListe();
    const entete = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
    expect(entete).toMatch(/conteneur-page[\s\S]*<img[^>]*alt="GDGSR"/);
    expect(texte(entete)).toContain("Se déconnecter");
  });
});

// ------------------------------------------------------------------------------------------------------------------ 4. caracterisation /observations/[id]
describe("caracterisation de /observations/[id] : nominal, erreur, refus", () => {
  it("nominal : titre unique, statut, editeur ; PROVISOIRE a cote du resultat calcule", async () => {
    const html = await pageFiche(fiche(VALIDEE));
    verifierStructure(html, "validee");
    expect(texte(/<h1\b[^>]*>[\s\S]*?<\/h1>/.exec(html)[0])).toBe("Enseignant Test A · Mathématiques · Classe Test 1");
    const bloc = /<section\b[^>]*data-testid="resultat"[^>]*>[\s\S]*?<\/section>/.exec(html)[0];
    expect(texte(bloc)).toContain("85 / 100 — classe B");
    expect(bloc).toContain('data-testid="provisoire"');
    expect(texte(bloc)).toContain("PROVISOIRE");
    expect(html).toContain('data-testid="editeur"');
  });
  it("erreur de formulaire : role alert, icone decorative, texte, motifs, lien de rechargement en cas de conflit", async () => {
    const html = await pageFiche(fiche(), {}, { cause: "conflit", message: "La fiche a changé depuis votre dernière lecture : rechargez-la.", details: ["Premier motif de test"] });
    expect(html).toMatch(/<div[^>]*class="erreur[ "][^>]*role="alert"[^>]*>\s*<svg[^>]*aria-hidden="true"/);
    expect(texte(html)).toContain("La fiche a changé depuis votre dernière lecture : rechargez-la.");
    expect(texte(html)).toContain("Premier motif de test");
    expect(html).toMatch(/<a[^>]*data-sveltekit-reload[^>]*>Recharger la fiche<\/a>/);
    verifierStructure(html, "erreur de formulaire");
  });
  it("succes : message en role status", async () => {
    expect(await pageFiche(fiche(VALIDEE), {}, { ok: "Fiche validée." })).toMatch(/<p[^>]*class="ok[ "][^>]*role="status"[^>]*>Fiche validée\.<\/p>/);
  });
  it("refus d'acces : 404 (fiche inexistante OU hors perimetre, indiscernables), 403 et 500 sont des pages soignees, dans le layout, avec le conteneur", async () => {
    const titre = (h) => texte(/<h1\b[^>]*>[\s\S]*?<\/h1>/.exec(h)[0]);
    const h404 = await pageErreur(404);
    verifierStructure(h404, "404");
    expect(titre(h404)).toBe("Page introuvable");
    expect(texte(h404)).toContain("Cette page est introuvable, ou vous n'y avez pas accès.");
    expect(h404).toMatch(/href="[^"]*\/"[^>]*>Retour à l'accueil</);
    const h403 = await pageErreur(403);
    verifierStructure(h403, "403");
    expect(titre(h403)).toBe("Accès refusé");
    expect(texte(h403)).toContain("Vous n'avez pas accès à cette page.");
    const h500 = await pageErreur(500);
    verifierStructure(h500, "500");
    expect(titre(h500)).toBe("Une erreur est survenue");
    for (const h of [h404, h403, h500]) expect(h).not.toContain("message interne"); // le message technique n'est jamais affiche
  });
  it("gardes d'acces : chaque load et chaque action de /observations et /observations/[id] commence par la garde de session ; fiche inconnue = 404", () => {
    const garde = /(?:load: PageServerLoad = async|^ {2}\w+: async) \(\{[^}]*\}\) => \{\s*\n\s*if \(!locals\.userId\) redirect\(303, "\/"\);/gm;
    const fonction = /(?:load: PageServerLoad = async|^ {2}\w+: async) \(\{[^}]*\}\) => \{/gm;
    for (const chemin of ["routes/observations/+page.server.ts", "routes/observations/[id]/+page.server.ts"]) {
      const src = readFileSync(join(SRC, chemin), "utf8");
      const attendus = compter(src, fonction);
      expect(attendus, `${chemin} : load + actions`).toBeGreaterThanOrEqual(2);
      expect(compter(src, garde), `${chemin} : une garde par load et par action`).toBe(attendus);
    }
    expect(readFileSync(join(SRC, "routes/observations/[id]/+page.server.ts"), "utf8")).toMatch(/if \(!o\) error\(404,/);
  });
});
