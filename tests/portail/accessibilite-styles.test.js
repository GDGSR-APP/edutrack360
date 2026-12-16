/*
 * Accessibilite des STYLES du portail (ADR 0006 point 7 et ADR 0008) : controles statiques sur les sources CSS et Svelte.
 *   1. `--et-outline-variant` (gris tres clair, ~1,7:1) ne delimite JAMAIS un controle interactif (bouton, champ, lien, selecteur...).
 *   2. Le contour de focus n'est jamais supprime, et le focus clavier est epais.
 *   3. Cibles tactiles : le jeton vaut 44 px au moins et les boutons et le lien d'evitement l'emploient.
 *   4. Aucune transition ni animation ne survit a `prefers-reduced-motion: reduce`.
 * Ces controles lisent le texte des sources : ils ne remplacent pas un essai au clavier ni une mesure dans un navigateur.
 * Temoin positif : le detecteur du point 1 est eprouve sur des exemples qu'il DOIT refuser et sur des emplois decoratifs qu'il DOIT laisser passer.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(process.cwd(), "portail", "src");
const lire = (...p) => readFileSync(join(SRC, ...p), "utf8");

function fichiers(dossier, extensions) {
  const sortie = [];
  for (const nom of readdirSync(dossier)) {
    if (nom === "node_modules") continue;
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) sortie.push(...fichiers(chemin, extensions));
    else if (extensions.some((e) => nom.endsWith(e))) sortie.push(chemin);
  }
  return sortie;
}

/** Selecteurs qui designent un controle interactif (balise, ou classe de controle du portail). */
const CONTROLE = /(^|[\s,>+~(])(button|input|select|textarea|a|summary)\b|\.(champ|bouton|lien|lien-carte|action|evitement|radio|option|declencheur)\b|\[type=/;

/** Regles CSS « selecteur { corps } » dont un selecteur designe un controle ET dont le corps emploie --et-outline-variant. */
function reglesFautives(css) {
  const fautives = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const [, selecteurs, corps] = m;
    if (!/outline-variant/.test(corps)) continue;
    if (selecteurs.split(",").some((s) => CONTROLE.test(s.trim()))) fautives.push(`${selecteurs.trim()} { … outline-variant … }`);
  }
  return fautives;
}

describe("detecteur « outline-variant autour d'un controle » (temoin positif)", () => {
  it("refuse un controle borde en outline-variant", () => {
    expect(reglesFautives(".champ { border: thin solid var(--et-outline-variant); }")).toHaveLength(1);
    expect(reglesFautives("button { border: 2px solid var(--et-outline-variant); }")).toHaveLength(1);
    expect(reglesFautives("input, select { outline: thin solid var(--et-outline-variant); }")).toHaveLength(1);
    expect(reglesFautives("a.lien:hover { border-color: var(--et-outline-variant); }")).toHaveLength(1);
  });
  it("laisse passer les separateurs et cadres decoratifs", () => {
    expect(reglesFautives("td, th { border-block-end: thin solid var(--et-outline-variant); }")).toEqual([]);
    expect(reglesFautives("fieldset { border: thin solid var(--et-outline-variant); }")).toEqual([]);
    expect(reglesFautives(".carte { border: thin solid var(--et-outline-variant); }")).toEqual([]);
  });
});

describe("styles du portail", () => {
  const cibles = fichiers(SRC, [".svelte", ".css"]);

  it("temoin : il y a des fichiers de style a controler", () => {
    expect(cibles.length).toBeGreaterThan(5);
  });

  it("1. aucun controle n'est delimite par --et-outline-variant", () => {
    const fautifs = [];
    for (const chemin of cibles) {
      // Seuls les blocs <style> des composants et les .css : le balisage n'est pas du CSS.
      const texte = readFileSync(chemin, "utf8");
      const css = chemin.endsWith(".css") ? texte : [...texte.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
      for (const f of reglesFautives(css)) fautifs.push(`${relative(process.cwd(), chemin)} : ${f}`);
    }
    expect(fautifs, `controles delimites par outline-variant :\n${fautifs.join("\n")}`).toEqual([]);
  });

  it("2. le contour de focus n'est jamais supprime (ni outline: none, ni outline: 0, ni outline-style: none)", () => {
    const fautifs = [];
    for (const chemin of cibles) if (/outline\s*:\s*(none|0)\b|outline-style\s*:\s*none/.test(readFileSync(chemin, "utf8"))) fautifs.push(relative(process.cwd(), chemin));
    expect(fautifs, `focus supprime dans : ${fautifs.join(", ")}`).toEqual([]);
  });

  it("2. le focus clavier est un contour epais, decale, en couleur primaire (base.css)", () => {
    expect(lire("lib", "styles", "base.css")).toMatch(/:focus-visible\s*\{[^}]*outline:\s*thick solid var\(--et-primary\);[^}]*outline-offset:\s*var\(--et-space-xs\);/);
  });

  it("3. cibles tactiles : le jeton vaut au moins 44 px ; boutons et lien d'evitement l'emploient", () => {
    const tokens = lire("lib", "styles", "tokens.css");
    const touch = Number(/--et-touch-min:\s*(\d+)px/.exec(tokens)?.[1]);
    const champ = Number(/--et-touch-field:\s*(\d+)px/.exec(tokens)?.[1]);
    expect(touch).toBeGreaterThanOrEqual(44);
    expect(champ).toBeGreaterThanOrEqual(touch);
    const base = lire("lib", "styles", "base.css");
    expect(base).toMatch(/\nbutton\s*\{[^}]*min-block-size:\s*var\(--et-touch-min\);[^}]*min-inline-size:\s*var\(--et-touch-min\);/);
    expect(base).toMatch(/\.evitement\s*\{[^}]*min-block-size:\s*var\(--et-touch-min\);/);
  });

  it("4. toute transition ou animation est neutralisee par prefers-reduced-motion", () => {
    const base = lire("lib", "styles", "base.css");
    // la regle existe, vise tout, et coupe transition ET animation
    expect(base).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\*[^}]*\{[^}]*transition:\s*none !important;[^}]*animation:\s*none !important;/);
    // et aucun fichier ne contourne la regle : aucune transition/animation CSS ailleurs sans que base.css ne la couvre (la regle est globale : `*`)
    const avecMouvement = cibles.filter((c) => /(^|[;\s{])(transition|animation)(-[a-z]+)?\s*:/m.test(readFileSync(c, "utf8")) && !c.endsWith("base.css"));
    expect(avecMouvement.map((c) => relative(process.cwd(), c)), "ces fichiers declarent un mouvement : verifier qu'il est couvert par la regle globale de base.css").toEqual([]);
  });
});

describe("menu de theme : controles d'accessibilite statiques (MenuTheme.svelte)", () => {
  const menu = lire("lib", "MenuTheme.svelte");
  it("le detecteur reconnait .option et .declencheur comme controles (temoin)", () => {
    expect(reglesFautives(".option:hover { background: var(--et-outline-variant); }")).toHaveLength(1);
    expect(reglesFautives(".declencheur { border: thin solid var(--et-outline-variant); }")).toHaveLength(1);
  });
  it("aucun JavaScript : pas de <script> de comportement, pas de gestionnaire onclick/onkeydown, ouverture par popover natif", () => {
    expect(menu).not.toMatch(/\son(click|keydown|keyup|toggle|focus|blur)\s*=|addEventListener|showPopover|hidePopover/);
    expect(menu).toMatch(/popovertarget="menu-theme"/);
    expect(menu).toMatch(/id="menu-theme"[^>]*\spopover/);
  });
  it("declencheur 44 px au moins (jeton), options 44 px au moins (base.css), icones aria-hidden", () => {
    expect(menu).toMatch(/\.declencheur\s*\{[^}]*inline-size:\s*var\(--et-touch-min\);[^}]*block-size:\s*var\(--et-touch-min\);/);
    expect(menu).not.toMatch(/\.option\s*\{[^}]*(?:block-size|height):/); // la hauteur vient du bouton de base (min 44 px)
    expect(menu.match(/<svg\b[^>]*>/g).every((s) => /aria-hidden="true"/.test(s))).toBe(true);
  });
  it("popover : marge nulle et decalages fixes par proprietes logiques, largeur bornee a la fenetre (pas de debordement a 360 px)", () => {
    expect(menu).toMatch(/\.menu\s*\{[^}]*margin:\s*0;[^}]*inset:\s*auto;[^}]*inset-block-start:[^}]*inset-inline-end:\s*var\(--et-space-page-margin\);/);
    expect(menu).toMatch(/max-inline-size:\s*calc\(100vw - 2 \* var\(--et-space-page-margin\)\)/);
  });
});
