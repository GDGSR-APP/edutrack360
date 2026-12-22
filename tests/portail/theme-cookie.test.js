/*
 * Choix du theme (ADR 0008) : cookie `et-theme` pose par POST /theme, lu par hooks.server.ts, qui pose `data-theme` sur <html>.
 *
 * 1. Logique pure (portail/src/lib/theme.ts) : liste blanche des valeurs, theme effectif par route, URL de retour (anti-redirection ouverte).
 * 2. Portail CONSTRUIT pour la production (comme csrf-production.test.js : `vite build` puis `node build`, car le controle d'Origin n'existe pas en
 *    mode dev) : attributs du cookie, refus CSRF, refus d'une valeur inconnue, redirections, et attribut data-theme dans le HTML servi.
 *
 * Chaque refus est precede d'un temoin positif (la meme requete legitime est ACCEPTEE), pour qu'un refus ne soit pas du a un serveur mal configure.
 * Aucune base, aucun Google. Prerequis : `npm ci` dans portail/ (la CI le fait).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { attributTheme, lireChoixTheme, themeEffectif, urlRetourSure } from "../../portail/src/lib/theme.ts";

describe("logique du theme (pure)", () => {
  it("liste blanche : seules `light` et `dark` sont acceptees", () => {
    expect(lireChoixTheme("light")).toBe("light");
    expect(lireChoixTheme("dark")).toBe("dark");
    for (const v of [undefined, null, "", "system", "Dark", "dark ", "<script>", "light; Path=/", 1, {}]) expect(lireChoixTheme(v), String(v)).toBeNull();
  });

  it("theme effectif : le choix suit sur les pages migrees, le clair est impose ailleurs", () => {
    expect(themeEffectif("dark", "/")).toBe("dark");
    expect(themeEffectif("dark", "/observations")).toBe("dark");
    expect(themeEffectif(null, "/observations")).toBeNull(); // Systeme
    expect(themeEffectif("dark", "/observations/[id]")).toBe("dark"); // fiche migree (lot 5a)
    expect(themeEffectif("dark", "/admin/import")).toBe("light");
    expect(themeEffectif("dark", null)).toBe("light"); // page d'erreur
    expect(themeEffectif(null, "/admin/import")).toBe("light");
  });

  it("attribut : data-theme pour un choix, rien pour « Systeme »", () => {
    expect(attributTheme("dark")).toBe(' data-theme="dark"');
    expect(attributTheme("light")).toBe(' data-theme="light"');
    expect(attributTheme(null)).toBe("");
  });

  it("URL de retour : chemins internes acceptes", () => {
    expect(urlRetourSure("/")).toBe("/");
    expect(urlRetourSure("/observations")).toBe("/observations");
    expect(urlRetourSure("/observations?x=1&y=2")).toBe("/observations?x=1&y=2");
    expect(urlRetourSure("/observations/abc#ancre")).toBe("/observations/abc"); // fragment retire
  });

  it("URL de retour : tout ce qui sortirait du site retombe sur l'accueil", () => {
    const hostiles = [
      "//evil.example", "//evil.example/x", "https://evil.example", "http://evil.example/", "HTTPS://evil.example", "javascript:alert(1)",
      "/\\evil.example", "\\\\evil.example", "/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "evil.example", "observations", "",
      "/theme", "/theme?retour=/", undefined, null, 42, {}, "/" + "a".repeat(600),
    ];
    for (const h of hostiles) expect(urlRetourSure(h), JSON.stringify(h)?.slice(0, 40)).toBe("/");
  });
});

const PORTAIL = join(process.cwd(), "portail");
let serveur;
let sortie = "";
let origin;

const portLibre = () =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });

const envPortail = (port) => ({
  ...process.env,
  NODE_ENV: "production",
  HOST: "127.0.0.1",
  PORT: String(port),
  ORIGIN: `http://127.0.0.1:${port}`,
  PORTAIL_ORIGIN: `http://127.0.0.1:${port}`,
  PORTAIL_INSTANCES: "1",
  GOOGLE_OAUTH_CLIENT_ID: "essai-factice",
  GOOGLE_OAUTH_CLIENT_SECRET: "essai-factice",
  GOOGLE_WORKSPACE_ALLOWED_DOMAIN: "exemple.invalid",
  SESSION_COOKIE_NAME: "essai_session",
  SESSION_COOKIE_PASSWORD: randomBytes(32).toString("hex") /* genere a chaque execution : aucun secret litteral */,
  LOGIN_FLOW_COOKIE_PASSWORD: randomBytes(32).toString("hex"),
  APP_ROLE_DATABASE_URL: "postgresql://inutilise:inutilise@127.0.0.1:1/inutilise",
});

const choisir = (corps, entetes = {}) =>
  fetch(`${origin}/theme`, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: origin, ...entetes },
    body: new URLSearchParams(corps).toString(),
  });

const htmlAvecCookie = async (chemin, cookie) => {
  const r = await fetch(origin + chemin, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: r.status, html: await r.text() };
};
const balisehtml = (html) => /<html\b[^>]*>/.exec(html)?.[0] ?? "";

describe("portail construit pour la production : cookie de theme", () => {
  beforeAll(async () => {
    if (!existsSync(join(PORTAIL, "node_modules", "vite", "bin", "vite.js")))
      throw new Error("portail/node_modules absent : lancer `npm ci --prefix portail` avant cette suite.");
    const port = await portLibre();
    origin = `http://127.0.0.1:${port}`;
    const env = envPortail(port);

    rmSync(join(PORTAIL, "build"), { recursive: true, force: true });
    const build = spawnSync(process.execPath, [join(PORTAIL, "node_modules", "vite", "bin", "vite.js"), "build"], { cwd: PORTAIL, env, encoding: "utf8" });
    if (build.status !== 0) throw new Error(`vite build a echoue :\n${build.stdout}\n${build.stderr}`);
    if (!existsSync(join(PORTAIL, "build", "index.js"))) throw new Error("portail/build/index.js absent apres le build");

    serveur = spawn(process.execPath, ["build"], { cwd: PORTAIL, env });
    serveur.stdout.on("data", (d) => (sortie += d));
    serveur.stderr.on("data", (d) => (sortie += d));
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(origin + "/")).status === 200) return;
      } catch {
        /* pas encore pret */
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`le portail construit ne repond pas :\n${sortie}`);
  }, 300_000);

  afterAll(() => {
    serveur?.kill();
  });

  it("temoin : c'est bien une construction de production", async () => {
    const { html } = await htmlAvecCookie("/");
    expect(html).toContain("/_app/immutable/");
    expect(html).not.toContain("/@vite/client");
  });

  it("choisir « sombre » : 303 vers la page d'origine, cookie HttpOnly / SameSite=Lax / Path=/ / un an", async () => {
    const r = await choisir({ theme: "dark", retour: "/observations" });
    expect(r.status).toBe(303);
    expect(new URL(r.headers.get("location"), origin).pathname).toBe("/observations");
    const cookie = r.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^et-theme=dark;/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/Max-Age=31536000/);
  });

  it("choisir « clair » pose le cookie light ; « Systeme » le retire", async () => {
    expect((await choisir({ theme: "light", retour: "/" })).headers.get("set-cookie")).toMatch(/^et-theme=light;/);
    const r = await choisir({ theme: "system", retour: "/" }, { Cookie: "et-theme=dark" });
    expect(r.status).toBe(303);
    const cookie = r.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^et-theme=;/);
    expect(cookie).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
  });

  it("URL de retour hostile : redirection vers l'accueil, jamais vers l'exterieur (temoin : le retour legitime est suivi)", async () => {
    const bon = await choisir({ theme: "dark", retour: "/observations" });
    expect(new URL(bon.headers.get("location"), origin).pathname).toBe("/observations");
    for (const retour of ["//evil.example", "https://evil.example/x", "/\\evil.example", "javascript:alert(1)"]) {
      const r = await choisir({ theme: "dark", retour });
      expect(r.status, retour).toBe(303);
      const loc = new URL(r.headers.get("location"), origin);
      expect(loc.origin, retour).toBe(origin);
      expect(loc.pathname, retour).toBe("/");
    }
  });

  it("valeur inconnue : 400 et aucun cookie (temoin : « dark » est accepte)", async () => {
    expect((await choisir({ theme: "dark", retour: "/" })).status).toBe(303);
    const r = await choisir({ theme: "rose", retour: "/" });
    expect(r.status).toBe(400);
    expect(r.headers.get("set-cookie")).toBeNull();
  });

  it("CSRF : une origine etrangere est refusee (temoin : la meme requete avec la bonne origine est acceptee)", async () => {
    expect((await choisir({ theme: "dark", retour: "/" })).status).toBe(303);
    const r = await choisir({ theme: "dark", retour: "/" }, { Origin: "https://evil.example" });
    expect(r.status).toBe(403);
    expect(r.headers.get("set-cookie")).toBeNull();
  });

  it("le cookie pilote <html data-theme> des le premier rendu, sur une page migree", async () => {
    expect(balisehtml((await htmlAvecCookie("/", "et-theme=dark")).html)).toContain('data-theme="dark"');
    expect(balisehtml((await htmlAvecCookie("/", "et-theme=light")).html)).toContain('data-theme="light"');
    const sans = (await htmlAvecCookie("/")).html;
    expect(balisehtml(sans)).not.toContain("data-theme"); // Systeme
    expect(sans).not.toContain("%et.theme%"); // l'emplacement est toujours remplace
  });

  it("une valeur inconnue ou hostile dans le cookie est ignoree (jamais recopiee dans le HTML)", async () => {
    for (const valeur of ["rose", "dark\"><script>x</script>", "DARK", ""]) {
      const { html } = await htmlAvecCookie("/", `et-theme=${encodeURIComponent(valeur)}`);
      expect(balisehtml(html), valeur).not.toContain("data-theme");
      expect(html).not.toContain("<script>x</script>");
    }
  });

  it("une page non migree (ici la page d'erreur) reste en theme clair, meme avec le cookie sombre", async () => {
    const { status, html } = await htmlAvecCookie("/cette-page-n-existe-pas", "et-theme=dark");
    expect(status).toBe(404);
    expect(balisehtml(html)).toContain('data-theme="light"');
  });

  it("une vraie 404 (construction de production) est servie par +error.svelte : texte commun, lien d'accueil, un seul <main id=contenu>, aucun detail technique", async () => {
    const { status, html } = await htmlAvecCookie("/cette-page-n-existe-pas", "");
    expect(status).toBe(404);
    expect(html).toContain("Cette page est introuvable, ou vous n'y avez pas accès.");
    expect(html).toContain("Retour à l'accueil");
    expect(html.match(/<main\b[^>]*id="contenu"/g)).toHaveLength(1);
    expect(html.match(/class="[^"]*\bevitement\b/g)).toHaveLength(1);
    // hors <script> : le script d'hydratation de SvelteKit porte son propre message neutre (« Not Found »), qui n'est pas affiche ; le TEXTE de la page, lui, n'en contient aucun
    expect(html.replace(/<script\b[\s\S]*?<\/script>/g, "")).not.toMatch(/Not Found|Internal Error/);
  });
});
