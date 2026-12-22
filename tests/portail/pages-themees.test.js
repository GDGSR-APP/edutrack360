/*
 * Lot 5a : la fiche /observations/[id] entre dans PAGES_THEMEES (theme.ts).
 *
 * Ce que ces tests figent :
 *  (1) la liste est EXACTEMENT ["/", "/observations", "/observations/[id]"] ; /admin/import et les pages d'erreur restent forces en clair, quel que soit le choix ;
 *  (2) la matrice de themeEffectif pour la nouvelle route ;
 *  (3) STATIQUE : pour chaque route de la liste, la page, le layout racine et TOUS les composants .svelte qu'ils importent (transitivement) ne contiennent
 *      aucune couleur litterale dans leur bloc <style>, leurs attributs style="" ni leurs attributs SVG (fill, stroke) : une route themee ne doit jamais
 *      porter une couleur qui ne change pas avec le theme.
 *
 * NON TESTE : le rendu sombre reel (aucun navigateur ici) ; les contrastes sombres de l'editeur sont mesures sur les jetons (editeur-jetons.test.js).
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { PAGES_THEMEES, themeEffectif } from "../../portail/src/lib/theme.ts";

const SRC = join(process.cwd(), "portail", "src");

describe("liste des routes themees", () => {
  it("est exactement l'accueil, la liste des observations et la fiche", () => {
    expect([...PAGES_THEMEES]).toEqual(["/", "/observations", "/observations/[id]"]);
  });
  it.each([["light", "light"], ["dark", "dark"], [null, null]])("choix %s sur /observations/[id] -> %s (la fiche suit le choix)", (choix, attendu) => {
    expect(themeEffectif(choix, "/observations/[id]")).toBe(attendu);
  });
  it.each(["/admin/import", "/admin", "/theme", "/auth/callback", "/observations/[id]/autre", null])("route hors liste %s : « light » quel que soit le choix", (route) => {
    for (const choix of ["light", "dark", null]) expect(themeEffectif(choix, route), `${choix} sur ${route}`).toBe("light");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------
const NOMMEES = new Set([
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
  "white", "whitesmoke", "yellow", "yellowgreen",
  "canvas", "canvastext", "linktext", "visitedtext", "activetext", "buttonface", "buttontext", "buttonborder", "field", "fieldtext", "highlight",
  "highlighttext", "selecteditem", "selecteditemtext", "mark", "marktext", "graytext", "accentcolor", "accentcolortext",
]);
// `transparent`, `currentcolor` et `none` ne fixent aucune teinte : ils suivent le contexte, donc le theme.

/** Fichier de page d'une route SvelteKit : "/" -> routes/+page.svelte ; "/observations/[id]" -> routes/observations/[id]/+page.svelte. */
const pageDe = (route) => join(SRC, "routes", ...route.split("/").filter(Boolean), "+page.svelte");

/** Les .svelte atteints depuis ces fichiers par des imports (#lib/..., chemins relatifs), transitivement, racines comprises. */
function fermeture(racines) {
  const vus = new Set();
  const pile = [...racines];
  while (pile.length) {
    const f = normalize(pile.pop());
    if (vus.has(f)) continue;
    vus.add(f);
    for (const m of readFileSync(f, "utf8").matchAll(/from\s+["']([^"']+\.svelte)["']/g)) {
      const spec = m[1];
      const cible = spec.startsWith("#lib/") ? join(SRC, "lib", spec.slice(5)) : spec.startsWith(".") ? join(dirname(f), spec) : null;
      if (cible && existsSync(cible)) pile.push(cible);
    }
  }
  return [...vus];
}

/** Faute de couleur litterale dans une valeur (declaration CSS ou valeur d'attribut) : texte de la faute, ou null. */
function fauteDeValeur(valeur) {
  const v = valeur.replace(/var\([^)]*\)/g, "VAR");
  if (/#[0-9a-fA-F]{3,8}\b/.test(v) || /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/.test(v)) return v;
  return v.toLowerCase().split(/[^a-z]+/).some((mot) => NOMMEES.has(mot)) ? v : null;
}

/** Couleurs litterales d'un .svelte : bloc <style>, attributs style="", attributs SVG fill / stroke. Les commentaires et le <script> sont ignores. */
function coulleursEnDur(source) {
  const fautes = [];
  const styles = [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, ""));
  for (const css of styles) for (const m of css.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) { const f = fauteDeValeur(m[2]); if (f) fautes.push(`<style> ${m[1]}: ${f}`); }
  const marquage = source.replace(/<script[^>]*>[\s\S]*?<\/script>/g, "").replace(/<style[^>]*>[\s\S]*?<\/style>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  for (const m of marquage.matchAll(/\bstyle\s*=\s*"([^"]*)"/g)) for (const d of m[1].split(";")) { const f = fauteDeValeur(d.slice(d.indexOf(":") + 1)); if (f) fautes.push(`style="" ${d.trim()}`); }
  for (const m of marquage.matchAll(/\b(fill|stroke|color|bgcolor|stop-color|flood-color)\s*=\s*"([^"]*)"/g)) { const f = fauteDeValeur(m[2]); if (f) fautes.push(`${m[1]}="${m[2]}"`); }
  return fautes;
}

const FICHIERS = (route) => fermeture([pageDe(route), join(SRC, "routes", "+layout.svelte")]);

describe("routes themees : aucune couleur litterale dans la page, le layout et les composants importes", () => {
  it("temoin : les fermetures contiennent bien ce qu'elles doivent (fiche : EditeurFiche, Provisoire ; layout : EnTete, MenuTheme)", () => {
    const noms = FICHIERS("/observations/[id]").map((f) => relative(SRC, f).replace(/\\/g, "/"));
    for (const attendu of ["routes/observations/[id]/+page.svelte", "lib/EditeurFiche.svelte", "lib/Provisoire.svelte", "routes/+layout.svelte", "lib/EnTete.svelte", "lib/MenuTheme.svelte"])
      expect(noms, attendu).toContain(attendu);
  });
  it("temoin du detecteur : il repere #hex, rgb(), un mot-cle, Canvas, un style en ligne et un fill SVG", () => {
    expect(coulleursEnDur("<style>a { color: #a00; }</style>")).toHaveLength(1);
    expect(coulleursEnDur("<style>a { background: rgb(0 0 0 / .5); }</style>")).toHaveLength(1);
    expect(coulleursEnDur("<style>a { border: 1px solid red; }</style>")).toHaveLength(1);
    expect(coulleursEnDur("<style>a { background: Canvas; }</style>")).toHaveLength(1);
    expect(coulleursEnDur('<p style="color: white">x</p>')).toHaveLength(1);
    expect(coulleursEnDur('<svg fill="#fff"></svg>')).toHaveLength(1);
    expect(coulleursEnDur('<style>a { color: var(--et-primary); border: thin solid transparent; } /* red */</style><svg fill="none" stroke="currentColor"></svg>')).toEqual([]);
  });
  for (const route of PAGES_THEMEES) {
    it(`${route} : ${"page + layout + composants importes"} sans couleur en dur`, () => {
      const fichiers = FICHIERS(route);
      expect(fichiers.length).toBeGreaterThanOrEqual(3);
      const fautes = fichiers.flatMap((f) => coulleursEnDur(readFileSync(f, "utf8")).map((x) => `${relative(SRC, f)} : ${x}`));
      expect(fautes).toEqual([]);
    });
  }
});
