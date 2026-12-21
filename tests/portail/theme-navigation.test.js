/*
 * Theme a chaque navigation (correctif, ADR 0008). Le serveur pose `data-theme` sur <html> au chargement complet seulement (hooks.server.ts) ;
 * le layout racine le repose a chaque navigation cote client, par la MEME regle (themeEffectif, theme.ts) et avec le choix fourni par le
 * load serveur racine (le cookie est HttpOnly : le navigateur ne peut pas le lire).
 *
 * 1. Unitaire : matrice complete de themeEffectif (route themee / non themee / null) x (light / dark / null).
 * 2. Statique : le layout importe themeEffectif depuis theme.ts, n'ecrit aucune liste de routes ; aucun <script> en ligne (app.html, pages).
 * 3. Le load racine renvoie un choix valide ou « system » (valeur de cookie inconnue -> « system »), sans toucher aux gardes d'acces.
 *
 * CE QUE CES TESTS NE PROUVENT PAS : le comportement d'une navigation cote client (l'attribut change-t-il vraiment au clic sur « Ouvrir » ?).
 * Il exige un navigateur : voir la procedure manuelle du rapport. Ils figent la regle dont le client depend et l'absence de copie de cette regle.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PAGES_THEMEES, themeEffectif } from "../../portail/src/lib/theme.ts";

const PORTAIL = join(process.cwd(), "portail");
const SRC = join(PORTAIL, "src");

describe("themeEffectif : matrice route x choix", () => {
  const themee = PAGES_THEMEES[0];
  const nonThemee = "/observations/[id]";
  it("temoin : la route « themee » l'est bien, l'autre non", () => {
    expect(PAGES_THEMEES).toContain(themee);
    expect(PAGES_THEMEES).not.toContain(nonThemee);
  });
  it.each([
    ["light", themee, "light"], ["dark", themee, "dark"], [null, themee, null],
    ["light", nonThemee, "light"], ["dark", nonThemee, "light"], [null, nonThemee, "light"],
    ["light", null, "light"], ["dark", null, "light"], [null, null, "light"],
  ])("choix %s sur la route %s -> %s", (choix, route, attendu) => {
    expect(themeEffectif(choix, route)).toBe(attendu);
  });
  it("toutes les routes de la liste suivent le choix, aucune autre", () => {
    for (const r of PAGES_THEMEES) expect(themeEffectif("dark", r), r).toBe("dark");
    for (const r of ["/admin/import", "/observations/[id]", "/theme", "/auth/callback"]) expect(themeEffectif("dark", r), r).toBe("light");
  });
});

describe("code client du layout : une seule regle, aucun script en ligne", () => {
  const layout = readFileSync(join(SRC, "routes/+layout.svelte"), "utf8");
  const script = /<script[^>]*>([\s\S]*?)<\/script>/.exec(layout)[1].replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  it("importe themeEffectif depuis theme.ts et l'appelle avec la route courante (page.route.id)", () => {
    expect(script).toMatch(/import\s*\{[^}]*\bthemeEffectif\b[^}]*\}\s*from\s*"#lib\/theme\.ts"/);
    expect(script).toMatch(/themeEffectif\([^)]*page\.route\.id\s*\)/);
    expect(script).toMatch(/from "\$app\/state"/);
  });
  it("n'ecrit aucune liste de routes ni aucun chemin de route en dur, et ne reference pas PAGES_THEMEES", () => {
    expect(script).not.toMatch(/PAGES_THEMEES/);
    expect(script).not.toMatch(/["'`]\/[\w/\[\]-]*["'`]/); // aucun chemin de route entre guillemets
    expect(script).not.toMatch(/\.(includes|startsWith)\(/);
    expect(script).not.toMatch(/routeId|pathname/);
  });
  it("agit sur <html> par setAttribute / removeAttribute, sans eval ni Function", () => {
    expect(script).toMatch(/documentElement/);
    expect(script).toMatch(/setAttribute\("data-theme"/);
    expect(script).toMatch(/removeAttribute\("data-theme"\)/);
    expect(script).not.toMatch(/\beval\s*\(|new Function|innerHTML|insertAdjacentHTML/);
  });
  it("aucun <script> en ligne dans app.html ni dans les pages (hors le <script> de composant Svelte)", () => {
    expect(readFileSync(join(SRC, "app.html"), "utf8")).not.toMatch(/<script/i);
    const fautifs = [];
    (function parcourir(d) {
      for (const nom of readdirSync(d)) {
        const c = join(d, nom);
        if (statSync(c).isDirectory()) parcourir(c);
        else if (nom.endsWith(".svelte")) {
          const src = readFileSync(c, "utf8");
          // une balise <script> n'est admise qu'en tete de composant, avec lang="ts" (script de composant compile), jamais dans le balisage
          const balisage = src.replace(/<script\b[^>]*lang="ts"[^>]*>[\s\S]*?<\/script>/g, "").replace(/<!--[\s\S]*?-->/g, "");
          if (/<script\b/i.test(balisage) || /\{@html\b/.test(balisage)) fautifs.push(c);
        }
      }
    })(SRC);
    expect(fautifs).toEqual([]);
  });
});

describe("load serveur racine : le choix de theme fourni au client", () => {
  let vite;
  beforeAll(async () => {
    if (!existsSync(join(PORTAIL, "node_modules", "vite", "package.json"))) throw new Error("portail/node_modules absent : lancer `npm ci --prefix portail` avant cette suite.");
    const { createServer } = await import(pathToFileURL(join(PORTAIL, "node_modules", "vite", "dist", "node", "index.js")).href);
    vite = await createServer({ root: PORTAIL, appType: "custom", logLevel: "error", server: { middlewareMode: true, watch: null } });
  }, 120_000);
  afterAll(async () => {
    await vite?.close();
  });
  // Sans session : le load ne touche pas la base (email lu seulement s'il y a une session).
  const charger = async (cookie) => {
    const { load } = await vite.ssrLoadModule("/src/routes/+layout.server.ts");
    return load({ locals: { userId: null }, cookies: { get: (n) => (n === "et-theme" ? cookie : undefined) }, url: new URL("http://localhost/observations?x=1") });
  };
  it("valeur valide -> ce choix ; absente ou inconnue -> « system » (jamais recopiee)", async () => {
    expect((await charger("dark")).theme).toBe("dark");
    expect((await charger("light")).theme).toBe("light");
    for (const v of [undefined, "", "system", "Dark", "<script>", "dark; x=1"]) expect((await charger(v)).theme, String(v)).toBe("system");
  });
  it("sans session : aucune donnee de compte (le load racine n'ouvre aucun acces)", async () => {
    const d = await charger("dark");
    expect(d.sessionUserId).toBeNull();
    expect(d.email).toBeNull();
  });
  it("le load racine ne pose aucune garde et n'en retire aucune : les pages gardent les leurs (gardes comptees dans chaque load de page)", () => {
    const racine = readFileSync(join(SRC, "routes/+layout.server.ts"), "utf8");
    expect(racine).not.toMatch(/redirect\(|error\(/);
    for (const f of ["routes/observations/+page.server.ts", "routes/observations/[id]/+page.server.ts"]) expect(readFileSync(join(SRC, f), "utf8"), f).toMatch(/load: PageServerLoad = async \(\{[^}]*\}\) => \{\s*\n\s*if \(!locals\.userId\) redirect\(303, "\/"\);/);
  });
});
