/*
 * Lot 2 : le bloc <style> de EditeurFiche.svelte n'emploie que des jetons --et-* (tokens.css).
 *
 * Ce que ces tests figent :
 *  (1) STATIQUE : aucune couleur litterale (#hex, rgb(), hsl(), mot-cle de couleur nommee ou systeme, « transparent »), aucune famille de police
 *      litterale, aucun « px » (liste d'exceptions VIDE), et tout jeton employe existe dans tokens.css ;
 *  (2) LOT S : les regles de positionnement des blocs collants sont celles du lot S, mot pour mot ; les fonds collants sont OPAQUES, dans les deux themes ;
 *  (3) CONTRASTES : chaque paire avant-plan / arriere-plan employee par l'editeur est LUE dans le bloc <style> (aucun jeton recopie ici), puis mesuree
 *      dans les DEUX themes : 4,5:1 pour le texte, 3:1 pour les composants non textuels (contours, bordures d'etat, anneau de focus).
 *
 * L'utilitaire de contraste (luminance WCAG) est le MEME calcul que tests/portail/contrastes-jetons.test.js ; ce fichier-la n'exporte rien et ne doit pas
 * etre modifie, d'ou la copie, verifiee par des temoins (noir sur blanc : 21:1 ; memes valeurs que le test des jetons).
 *
 * NON TESTE : le rendu visuel reel (aucun navigateur ici) et le theme sombre de la fiche : la route /observations/[id] a ete ajoutee a PAGES_THEMEES (lot 5a),
 * mais ce test ne la rend pas en sombre ; les contrastes sombres sont mesures sur les jetons, pas sur un ecran.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PORTAIL = join(process.cwd(), "portail", "src");
const lire = (...p) => readFileSync(join(PORTAIL, ...p), "utf8").replace(/\r\n/g, "\n");
const sansCommentaires = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const STYLE = sansCommentaires(/<style>([\s\S]*?)<\/style>/.exec(lire("lib", "EditeurFiche.svelte"))[1]);
const TOKENS = lire("lib", "styles", "tokens.css");
const BASE = sansCommentaires(lire("lib", "styles", "base.css"));

/** Exceptions « px » : AUCUNE. Toute valeur en px vient d'un jeton (tokens.css). */
const EXCEPTIONS_PX = [];

// ---------------------------------------------------------------------------------------------------------------------------------------
// Lecture des regles et des jetons
// ---------------------------------------------------------------------------------------------------------------------------------------
/** Regles « selecteurs { declarations } » a plat (les regles des @media y figurent aussi) : [{ sels, decl, texte }]. */
function regles(css) {
  return [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({
    sels: m[1].split(",").map((s) => s.trim()),
    decl: Object.fromEntries(
      m[2].split(";").map((d) => d.trim()).filter(Boolean).map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()]),
    ),
    texte: m[2],
  }));
}
const REGLES = regles(STYLE);
const REGLES_BASE = regles(BASE);

/** Le jeton (--et-xxx) qu'une regle emploie pour une propriete ; pour `border-color`, le jeton de `border` si `border-color` est absent. */
function jeton(liste, selecteur, propriete) {
  for (const r of liste) {
    if (!r.sels.includes(selecteur)) continue;
    const valeur = r.decl[propriete] ?? (propriete === "border-color" ? r.decl.border : undefined);
    // raccourci « border: <epaisseur> solid <couleur> » : la couleur est le DERNIER jeton
    const jetons = valeur ? [...valeur.matchAll(/var\(--et-([a-z0-9-]+)\)/g)] : [];
    if (jetons.length) return jetons[jetons.length - 1][1];
  }
  throw new Error(`« ${selecteur} » : ${propriete} absent ou sans jeton --et-*`);
}
const dans = (selecteur, propriete) => jeton(REGLES, selecteur, propriete);
const dansBase = (selecteur, propriete) => jeton(REGLES_BASE, selecteur, propriete);

/** Declarations « --et-nom: valeur » d'un bloc de tokens.css (corps entre accolades, accolades equilibrees). */
function declarationsDuBloc(selecteur) {
  const debut = TOKENS.indexOf(selecteur);
  if (debut < 0) throw new Error(`bloc « ${selecteur} » absent de tokens.css`);
  const ouvre = TOKENS.indexOf("{", debut);
  let profondeur = 0;
  for (let i = ouvre; i < TOKENS.length; i++) {
    if (TOKENS[i] === "{") profondeur++;
    else if (TOKENS[i] === "}" && --profondeur === 0) {
      const corps = TOKENS.slice(ouvre + 1, i).replace(/\/\*[\s\S]*?\*\//g, "");
      return Object.fromEntries([...corps.matchAll(/(--et-[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim().replace(/\s+/g, " ")]));
    }
  }
  throw new Error(`bloc « ${selecteur} » non ferme`);
}
const CLAIR = declarationsDuBloc(":root {");
const SOMBRE = declarationsDuBloc(':root[data-theme="dark"]');
// Un jeton absent du bloc sombre garde sa valeur claire (heritage de :root).
const THEMES = { clair: CLAIR, sombre: { ...CLAIR, ...SOMBRE } };

const hexe = (theme, nom) => {
  const v = THEMES[theme][`--et-${nom}`];
  if (!v || !/^#[0-9A-Fa-f]{6}$/.test(v)) throw new Error(`jeton --et-${nom} absent du theme ${theme}, ou pas en #RRGGBB opaque`);
  return v.toUpperCase();
};
function luminance(couleur) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(couleur.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contraste(a, b) {
  const [clair, sombre] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (clair + 0.05) / (sombre + 0.05);
}
function sousLeSeuil(theme, paires, seuil) {
  return paires
    .map(([nom, avant, arriere]) => ({ nom, avant, arriere, rapport: contraste(hexe(theme, avant), hexe(theme, arriere)) }))
    .filter((p) => p.rapport < seuil)
    .map((p) => `[${theme}] ${p.nom} : ${p.avant} sur ${p.arriere} = ${p.rapport.toFixed(2)}:1 (minimum ${seuil}:1)`);
}

// ---------------------------------------------------------------------------------------------------------------------------------------
describe("temoins de l'utilitaire de contraste (memes valeurs que le test des jetons)", () => {
  it("noir sur blanc : 21:1 ; une couleur sur elle-meme : 1:1 ; theme sombre lu", () => {
    expect(contraste("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contraste("#18479E", "#18479E")).toBeCloseTo(1, 5);
    expect(THEMES.clair["--et-background"]).toBe("#F4F7FC");
    expect(THEMES.sombre["--et-background"]).toBe("#0F1729");
    expect(Object.keys(REGLES).length).toBeGreaterThan(40); // le bloc <style> est bien lu
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------
// 1. STATIQUE
// ---------------------------------------------------------------------------------------------------------------------------------------
const COULEURS_NOMMEES = [
  "aliceblue", "antiquewhite", "aqua", "aquamarine", "azure", "beige", "bisque", "black", "blanchedalmond", "blue", "blueviolet", "brown", "burlywood",
  "cadetblue", "chartreuse", "chocolate", "coral", "cornflowerblue", "cornsilk", "crimson", "cyan", "darkblue", "darkcyan", "darkgoldenrod", "darkgray",
  "darkgrey", "darkgreen", "darkkhaki", "darkmagenta", "darkolivegreen", "darkorange", "darkorchid", "darkred", "darksalmon", "darkseagreen",
  "darkslateblue", "darkslategray", "darkslategrey", "darkturquoise", "darkviolet", "deeppink", "deepskyblue", "dimgray", "dimgrey", "dodgerblue",
  "firebrick", "floralwhite", "forestgreen", "fuchsia", "gainsboro", "ghostwhite", "gold", "goldenrod", "gray", "grey", "green", "greenyellow",
  "honeydew", "hotpink", "indianred", "indigo", "ivory", "khaki", "lavender", "lavenderblush", "lawngreen", "lemonchiffon", "lightblue", "lightcoral",
  "lightcyan", "lightgoldenrodyellow", "lightgray", "lightgrey", "lightgreen", "lightpink", "lightsalmon", "lightseagreen", "lightskyblue",
  "lightslategray", "lightslategrey", "lightsteelblue", "lightyellow", "lime", "limegreen", "linen", "magenta", "maroon", "mediumaquamarine",
  "mediumblue", "mediumorchid", "mediumpurple", "mediumseagreen", "mediumslateblue", "mediumspringgreen", "mediumturquoise", "mediumvioletred",
  "midnightblue", "mintcream", "mistyrose", "moccasin", "navajowhite", "navy", "oldlace", "olive", "olivedrab", "orange", "orangered", "orchid",
  "palegoldenrod", "palegreen", "paleturquoise", "palevioletred", "papayawhip", "peachpuff", "peru", "pink", "plum", "powderblue", "purple",
  "rebeccapurple", "red", "rosybrown", "royalblue", "saddlebrown", "salmon", "sandybrown", "seagreen", "seashell", "sienna", "silver", "skyblue",
  "slateblue", "slategray", "slategrey", "snow", "springgreen", "steelblue", "tan", "teal", "thistle", "tomato", "turquoise", "violet", "wheat",
  "white", "whitesmoke", "yellow", "yellowgreen", "transparent",
  // couleurs systeme (dont « Canvas », l'ancien fond de l'enveloppe collante)
  "canvas", "canvastext", "linktext", "visitedtext", "activetext", "buttonface", "buttontext", "buttonborder", "field", "fieldtext", "highlight",
  "highlighttext", "selecteditem", "selecteditemtext", "mark", "marktext", "graytext", "accentcolor", "accentcolortext",
];
/** Valeurs de declaration, sans les var(...) (un nom de jeton comme --et-error n'est pas une couleur litterale). */
const valeurs = (css) => regles(css).flatMap((r) => Object.entries(r.decl).map(([p, v]) => ({ p, v: v.replace(/var\([^)]*\)/g, "VAR") })));

describe("EditeurFiche <style> : plus aucune valeur en dur", () => {
  it("aucune couleur litterale : ni #hex, ni rgb()/hsl()/hwb()/lab()/lch()/oklab()/oklch()/color(), ni mot-cle de couleur nomme ou systeme", () => {
    const fautes = [];
    for (const { p, v } of valeurs(STYLE)) {
      if (/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/.test(v)) fautes.push(`${p}: ${v}`);
      for (const mot of v.toLowerCase().split(/[^a-z]+/)) if (COULEURS_NOMMEES.includes(mot)) fautes.push(`${p}: ${v}`);
    }
    expect(fautes).toEqual([]);
  });
  it("aucune famille de police litterale : ni font-family autre que inherit, ni raccourci « font: »", () => {
    const fautes = [];
    for (const { p, v } of valeurs(STYLE)) {
      if (p === "font") fautes.push(`font: ${v}`);
      if (p === "font-family" && !/^(inherit|VAR)$/.test(v)) fautes.push(`font-family: ${v}`);
    }
    expect(fautes).toEqual([]);
  });
  it("aucune valeur en px (liste d'exceptions : " + (EXCEPTIONS_PX.length ? EXCEPTIONS_PX.join(", ") : "vide") + ")", () => {
    const fautes = valeurs(STYLE).filter(({ v }) => /\d\s*px\b/.test(v)).map(({ p, v }) => `${p}: ${v}`).filter((f) => !EXCEPTIONS_PX.includes(f));
    expect(fautes).toEqual([]);
  });
  it("tout jeton --et-* employe existe dans tokens.css (clair)", () => {
    const employes = new Set([...STYLE.matchAll(/var\((--et-[a-z0-9-]+)\)/g)].map((m) => m[1]));
    expect(employes.size).toBeGreaterThan(30);
    expect([...employes].filter((j) => !(j in CLAIR))).toEqual([]);
  });
  it("jamais de var() avec repli litteral (var(--et-x, #fff)) : le jeton est la seule source", () => {
    expect(STYLE).not.toMatch(/var\(\s*--[a-z0-9-]+\s*,/);
  });
  it("aucun jeton de couleur de l'orange decoratif (--et-accent) dans l'editeur ; seul --et-accent-text serait permis", () => {
    expect(STYLE).not.toMatch(/--et-accent\b(?!-text)/);
  });
  it("le focus n'est jamais retire ni masque : aucun outline: none / 0 dans l'editeur ; la regle :focus-visible commune reste dans base.css", () => {
    for (const { p, v } of valeurs(STYLE)) if (/^outline/.test(p)) expect(v, p).not.toMatch(/^(none|0)\b/);
    expect(dansBase(":focus-visible", "outline")).toBe("primary");
    expect(BASE).toMatch(/:focus-visible\s*\{[^}]*outline\s*:\s*thick\s+solid/);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------
// 2. LOT S : positionnement intact, fonds collants opaques
// ---------------------------------------------------------------------------------------------------------------------------------------
describe("EditeurFiche <style> : regles collantes du lot S intactes", () => {
  const POS = /^(position|top|z-index|max-height|overflow|overflow-y|display)$/;
  const positionnement = (selecteur) => {
    const r = REGLES.find((x) => x.sels.includes(selecteur));
    if (!r) throw new Error(`regle « ${selecteur} » absente`);
    return Object.fromEntries(Object.entries(r.decl).filter(([p]) => POS.test(p)));
  };
  it("positionnement mot pour mot : enveloppe, barre d'etat, grand ecran, chronometres", () => {
    expect(positionnement(".collant")).toEqual({ display: "contents" });
    expect(positionnement(".etat")).toEqual({ position: "sticky", top: "0", "z-index": "2" });
    expect(positionnement(".collant:not(.avis)")).toEqual({ display: "block", position: "sticky", top: "0", "z-index": "2", "max-height": "25vh", "overflow-y": "auto" });
    expect(positionnement(".collant:not(.avis) .etat")).toEqual({ position: "static" });
    expect(positionnement(".collant:not(.avis) .chronos")).toEqual({ display: "flex" });
  });
  it("une seule requete de media, a largeur >= 48rem ET hauteur >= 42rem ; elle contient les quatre regles de l'enveloppe", () => {
    const medias = [...STYLE.matchAll(/@media\s*([^{]+)\{/g)].map((m) => m[1].trim());
    expect(medias).toEqual(["(min-width: 48rem) and (min-height: 42rem)"]);
    const interieur = STYLE.slice(STYLE.indexOf("@media"));
    for (const s of [".collant:not(.avis) {", ".collant:not(.avis) .etat {", ".collant:not(.avis) .chronos {", ".collant:not(.avis) .chronos .ligne {"]) expect(interieur).toContain(s);
  });
  it("aucune AUTRE regle ne colle, ne defile, ni ne plafonne la hauteur : sticky, overflow, max-height, top et z-index n'existent que dans ces regles", () => {
    const permis = new Set([".etat", ".collant:not(.avis)", ".collant:not(.avis) .etat"]);
    const intrus = REGLES.filter((r) => Object.keys(r.decl).some((p) => /^(position|top|overflow|overflow-y|max-height|z-index)$/.test(p)) && !r.sels.some((s) => permis.has(s)));
    expect(intrus.map((r) => r.sels.join(", "))).toEqual([]);
    // et jamais de transform / filter / contain (ils casseraient le collant d'un descendant)
    expect(STYLE).not.toMatch(/\b(transform|filter|backdrop-filter|contain|will-change)\s*:/);
  });
  it("aucun top en dur autre que 0 : toute regle collante fixe top: 0", () => {
    for (const r of REGLES.filter((x) => /sticky/.test(x.decl.position ?? ""))) expect(r.decl.top, r.sels.join()).toBe("0");
  });
  for (const theme of ["clair", "sombre"]) {
    it(`fonds collants OPAQUES (jeton en #RRGGBB, jamais de transparence ni de degrade) : enveloppe, barre d'etat, barre d'alerte, chronometres [${theme}]`, () => {
      for (const [sel, prop] of [[".collant:not(.avis)", "background"], [".etat", "background"], [".etat.alerte", "background"], [".chronos", "background"]]) {
        const nom = dans(sel, prop);
        expect(() => hexe(theme, nom), `${sel} ${prop} : --et-${nom}`).not.toThrow();
      }
    });
  }
  it("fond de l'enveloppe collante = --et-background (le fond de la page, sur lequel elle s'etend), lu aussi dans base.css", () => {
    expect(dans(".collant:not(.avis)", "background")).toBe("background");
    expect(dansBase("body", "background")).toBe("background");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------
// 3. CONTRASTES, deux themes
// ---------------------------------------------------------------------------------------------------------------------------------------
const PAGE = dansBase("body", "background"); // fond de la page
const TEXTE_PAGE = dansBase("body", "color"); // texte courant
const BOUTON = { texte: dansBase("button", "color"), fond: dansBase("button", "background"), bord: dansBase("button", "border") };
const ANNEAU = dansBase(":focus-visible", "outline");

// Texte (4,5:1) : [nom, avant-plan, arriere-plan], tout est LU dans le bloc <style> ou dans base.css.
const TEXTE = () => [
  ["texte courant, libelles et descriptions de mesures (page)", TEXTE_PAGE, PAGE],
  ["barre d'etat", dans(".etat", "color"), dans(".etat", "background")],
  ["barre d'etat en alerte (conflit, erreur)", dans(".etat.alerte", "color"), dans(".etat.alerte", "background")],
  ["chronometres : libelles, valeurs, boutons de ligne", dans(".chronos", "color"), dans(".chronos", "background")],
  ["note (description) sur la page", dans(".note", "color"), PAGE],
  ["note (description) dans les chronometres", dans(".note", "color"), dans(".chronos", "background")],
  ["a confirmer (arbitrage)", dans(".arb", "color"), PAGE],
  ["message d'erreur de champ", dans(".erreur-champ", "color"), PAGE],
  ["bouton (secondaire par defaut)", BOUTON.texte, BOUTON.fond],
  ["bouton selectionne", dans(".sel", "color"), dans(".sel", "background")],
  ["lien-bouton sur la page", dans(".lien", "color"), PAGE],
  ["lien-bouton dans les chronometres", dans(".lien", "color"), dans(".chronos", "background")],
  ["lien-bouton dans un avis (copie locale, rappel)", dans(".lien", "color"), dans(".erreur", "background")],
  ["champ de saisie", dans('input[type="text"]', "color"), dans('input[type="text"]', "background")],
  ["indication d'un champ vide (placeholder)", dans('input[type="text"]::placeholder', "color"), dans('input[type="text"]', "background")],
  ["champ invalide", dans("input.invalide", "color"), dans("input.invalide", "background")],
  ["avis : conflit, copie locale, lecture seule, mesures inconnues, rappel", dans(".erreur", "color"), dans(".erreur", "background")],
  // lot 3 (issue #15) : deux familles d'avis en plus de l'erreur (conflit) ; chacune est lue dans le bloc <style>
  ["avis d'attention : copie locale, mesures inconnues, rappel", dans(".erreur.attention", "color"), dans(".erreur.attention", "background")],
  ["avis d'information : lecture seule", dans(".erreur.info", "color"), dans(".erreur.info", "background")],
  ["lien-bouton dans un avis d'attention (copie locale, rappel)", dans(".lien", "color"), dans(".erreur.attention", "background")],
  ["lien-bouton dans un avis d'information", dans(".lien", "color"), dans(".erreur.info", "background")],
  // lien « Se reconnecter » (balise a : couleur de base.css), au repos et au survol, sur chaque famille d'avis
  ["lien « Se reconnecter » dans un avis d'erreur", dansBase("a", "color"), dans(".erreur", "background")],
  ["lien « Se reconnecter » dans un avis d'erreur, au survol", dansBase("a:hover", "color"), dans(".erreur", "background")],
  ["lien dans un avis d'attention, au survol", dansBase("a:hover", "color"), dans(".erreur.attention", "background")],
  ["lien dans un avis d'information, au survol", dansBase("a:hover", "color"), dans(".erreur.info", "background")],
  ["avis : fiche complete", dans(".ok", "color"), dans(".ok", "background")],
  ["badge CRITIQUE", dans(".badge", "color"), dans(".badge", "background")],
];

// Non textuel (3:1) : contours de champ, bordures d'etat et d'avis, bouton, anneau de focus.
const NON_TEXTE = () => [
  ["bordure de la barre d'etat / la page", dans(".etat", "border-color"), PAGE],
  ["bordure de la barre d'etat / son fond", dans(".etat", "border-color"), dans(".etat", "background")],
  ["bordure de la barre d'alerte / la page", dans(".etat.alerte", "border-color"), PAGE],
  ["bordure de la barre d'alerte / son fond", dans(".etat.alerte", "border-color"), dans(".etat.alerte", "background")],
  ["bordure des chronometres / la page", dans(".chronos", "border-color"), PAGE],
  ["bordure des chronometres / leur fond", dans(".chronos", "border-color"), dans(".chronos", "background")],
  ["contour de champ / son fond", dans('input[type="text"]', "border-color"), dans('input[type="text"]', "background")],
  ["contour de champ / la page", dans('input[type="text"]', "border-color"), PAGE],
  ["contour de champ / les chronometres", dans('input[type="text"]', "border-color"), dans(".chronos", "background")],
  ["contour de champ invalide / son fond", dans("input.invalide", "border-color"), dans("input.invalide", "background")],
  ["contour de champ invalide / la page", dans("input.invalide", "border-color"), PAGE],
  ["bordure du bouton / la page", BOUTON.bord, PAGE],
  ["bordure du bouton / son fond", BOUTON.bord, BOUTON.fond],
  ["bouton selectionne : bordure / son fond", dans(".sel", "border-color"), dans(".sel", "background")],
  ["bouton selectionne : bordure / la page", dans(".sel", "border-color"), PAGE],
  ["bordure d'un avis / la page", dans(".erreur", "border-color"), PAGE],
  ["bordure d'un avis / son fond", dans(".erreur", "border-color"), dans(".erreur", "background")],
  ["bordure d'un avis d'attention / la page", dans(".erreur.attention", "border-color"), PAGE],
  ["bordure d'un avis d'attention / son fond", dans(".erreur.attention", "border-color"), dans(".erreur.attention", "background")],
  ["bordure d'un avis d'information / la page", dans(".erreur.info", "border-color"), PAGE],
  ["bordure d'un avis d'information / son fond", dans(".erreur.info", "border-color"), dans(".erreur.info", "background")],
  ["bordure « fiche complete » / la page", dans(".ok", "border-color"), PAGE],
  ["bordure « fiche complete » / son fond", dans(".ok", "border-color"), dans(".ok", "background")],
  ["bordure d'un badge / son fond", dans(".badge", "border-color"), dans(".badge", "background")],
  ["barre laterale d'une mesure / la page", dans(".mesure", "border-left"), PAGE],
  ["cadre d'un indicateur / la page", dans(".indic", "border"), PAGE],
  ["cadre d'un indicateur critique / la page", dans(".indic.crit", "border-color"), PAGE],
  ["filet de validation / la page", dans(".validation", "border-top"), PAGE],
  // anneau de focus : trace sur tout ce qui peut porter un controle (il est decale de la bordure du controle)
  ["anneau de focus / la page", ANNEAU, PAGE],
  ["anneau de focus / les chronometres", ANNEAU, dans(".chronos", "background")],
  ["anneau de focus / un avis", ANNEAU, dans(".erreur", "background")],
  ["anneau de focus / un avis d'attention", ANNEAU, dans(".erreur.attention", "background")],
  ["anneau de focus / un avis d'information", ANNEAU, dans(".erreur.info", "background")],
  ["anneau de focus / un champ", ANNEAU, dans('input[type="text"]', "background")],
  ["anneau de focus / un bouton selectionne", ANNEAU, dans(".sel", "background")],
];

describe("contrastes de l'editeur : paires LUES dans le bloc <style> (aucune recopiee)", () => {
  it("les paires sont bien lues (temoin contre une lecture vide ou fausse)", () => {
    expect(TEXTE().length).toBeGreaterThanOrEqual(23);
    expect(NON_TEXTE().length).toBeGreaterThanOrEqual(35);
    expect(TEXTE().find((p) => p[0] === "barre d'etat").slice(1)).toEqual(["on-surface", "surface-container-high"]);
    expect(TEXTE().find((p) => p[0].startsWith("avis : conflit")).slice(1)).toEqual(["on-error-container", "error-container"]);
    expect(ANNEAU).toBe("primary");
    expect(TEXTE().find((p) => p[0].startsWith("avis d'attention")).slice(1)).toEqual(["on-warning-container", "warning-container"]);
    expect(TEXTE().find((p) => p[0].startsWith("avis d'information")).slice(1)).toEqual(["on-secondary-container", "secondary-container"]);
  });
  it("toute regle de l'editeur qui pose un jeton de couleur est couverte : chaque jeton d'avant-plan et de fond employe figure dans au moins une paire", () => {
    const employes = new Set(TEXTE().flatMap((p) => [p[1], p[2]]).concat(NON_TEXTE().flatMap((p) => [p[1], p[2]])));
    // jetons de couleur employes par les proprietes color / background / border* du bloc <style>
    const manquants = new Set();
    for (const r of REGLES)
      for (const [p, v] of Object.entries(r.decl))
        if (/^(color|background|border(-[a-z]+)?)$/.test(p))
          for (const m of [...v.matchAll(/var\(--et-([a-z0-9-]+)\)/g)].slice(-1)) if (/^(on-|surface|background|primary|secondary|error|success|warning|outline)/.test(m[1]) && !employes.has(m[1])) manquants.add(`${r.sels.join()} ${p}: ${m[1]}`);
    // outline-variant ne borde que des filets decoratifs (.groupe), jamais un controle ni une information
    expect([...manquants].filter((x) => !x.endsWith(": outline-variant"))).toEqual([]);
  });
  for (const theme of ["clair", "sombre"]) {
    describe(`theme ${theme}`, () => {
      it("texte : chaque paire atteint 4,5:1", () => {
        expect(sousLeSeuil(theme, TEXTE(), 4.5)).toEqual([]);
      });
      it("composants non textuels (contours, bordures d'etat, anneau de focus) : chaque paire atteint 3:1", () => {
        expect(sousLeSeuil(theme, NON_TEXTE(), 3)).toEqual([]);
      });
    });
  }
});
