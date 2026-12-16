/*
 * ADR 0006 : aucune ressource externe au chargement. Le CSS et le HTML PRODUITS PAR LE BUILD DE PRODUCTION du portail ne contiennent
 * aucune URL http(s):// (ni @import, ni url(), ni <link>/<script> distants, ni police distante).
 *
 * Liste blanche : l'espace de noms SVG `http://www.w3.org/2000/svg` (identifiant, jamais telecharge). Rien d'autre.
 * Perimetre : tous les .css et .html du dossier `build` (client ET serveur) + le HTML reellement SERVI par le portail construit.
 * Le JS n'est pas scanne : il contient des liens de documentation dans des messages d'erreur, qui ne sont jamais charges.
 *
 * Temoin positif : le detecteur est d'abord eprouve sur des exemples qu'il DOIT refuser (@import Google Fonts, <script src> distant...)
 * et sur celui qu'il DOIT laisser passer (l'espace de noms SVG). Un detecteur qui ne trouve rien ne prouve rien.
 *
 * Meme methode que csrf-production.test.js (vite build + node build). Les fichiers de test tournent l'un apres l'autre
 * (vitest.config.js : fileParallelism false), donc le dossier `build` n'est jamais partage en meme temps.
 * Prerequis : `npm ci` dans portail/ (la CI le fait). Echoue BRUYAMMENT sinon. Aucune base, aucun Google.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { randomBytes } from "node:crypto";

const PORTAIL = join(process.cwd(), "portail");
const BUILD = join(PORTAIL, "build");
const LISTE_BLANCHE = new Set(["http://www.w3.org/2000/svg"]);

/** URL http(s):// presentes dans un texte, hors liste blanche. */
function urlsExternes(texte) {
  const trouvees = texte.match(/https?:\/\/[^\s"'`()<>\\]+/gi) ?? [];
  return trouvees.filter((u) => !LISTE_BLANCHE.has(u));
}

function fichiers(dossier, extensions) {
  const sortie = [];
  for (const nom of readdirSync(dossier)) {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) sortie.push(...fichiers(chemin, extensions));
    else if (extensions.some((e) => nom.endsWith(e))) sortie.push(chemin);
  }
  return sortie;
}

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

describe("detecteur d'URL externes (temoin positif)", () => {
  it("refuse une feuille de style ou une police distante", () => {
    expect(urlsExternes('@import url("https://fonts.googleapis.com/css2?family=PT+Sans");')).toEqual([
      "https://fonts.googleapis.com/css2?family=PT+Sans",
    ]);
    expect(urlsExternes("src: url(http://exemple.invalid/police.woff2)")).toEqual(["http://exemple.invalid/police.woff2"]);
    expect(urlsExternes('<script src="https://cdn.tailwindcss.com"></script>')).toEqual(["https://cdn.tailwindcss.com"]);
    expect(urlsExternes('<link rel="stylesheet" href="HTTPS://cdn.exemple.invalid/x.css">')).toHaveLength(1);
  });
  it("laisse passer l'espace de noms SVG, et lui seul", () => {
    expect(urlsExternes('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).toEqual([]);
    expect(urlsExternes('<svg xmlns="http://www.w3.org/2000/svg"></svg> http://www.w3.org/1999/xlink')).toEqual([
      "http://www.w3.org/1999/xlink",
    ]);
  });
});

describe("portail construit pour la production : aucune ressource externe", () => {
  beforeAll(async () => {
    if (!existsSync(join(PORTAIL, "node_modules", "vite", "bin", "vite.js")))
      throw new Error("portail/node_modules absent : lancer `npm ci --prefix portail` avant cette suite.");
    const port = await portLibre();
    origin = `http://127.0.0.1:${port}`;
    const env = envPortail(port);

    rmSync(BUILD, { recursive: true, force: true });
    const build = spawnSync(process.execPath, [join(PORTAIL, "node_modules", "vite", "bin", "vite.js"), "build"], {
      cwd: PORTAIL,
      env,
      encoding: "utf8",
    });
    if (build.status !== 0) throw new Error(`vite build a echoue :\n${build.stdout}\n${build.stderr}`);
    if (!existsSync(join(BUILD, "index.js"))) throw new Error("portail/build/index.js absent apres le build");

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

  it("temoin : le build contient du CSS et les trois polices auto-hebergees, donc on scanne quelque chose", () => {
    const css = fichiers(join(BUILD, "client"), [".css"]);
    expect(css.length).toBeGreaterThan(0);
    const polices = fichiers(join(BUILD, "client"), [".woff2"]).map((p) => p.split(/[\\/]/).pop());
    for (const famille of ["schibsted-grotesk", "pt-sans", "source-code-pro"])
      expect(
        polices.some((p) => p.startsWith(famille)),
        `police ${famille} absente du build`,
      ).toBe(true);
    // Les @font-face visent des fichiers du build, jamais un domaine.
    const toutCss = css.map((p) => readFileSync(p, "utf8")).join("\n");
    expect(toutCss).toContain("@font-face");
    expect(toutCss).toMatch(/url\([^)]*\.woff2\)/);
  });

  it("aucune URL http(s):// externe dans les .css et .html du build (client et serveur)", () => {
    const cibles = fichiers(BUILD, [".css", ".html"]);
    expect(cibles.length).toBeGreaterThan(0);
    const fautifs = [];
    for (const chemin of cibles) {
      const urls = urlsExternes(readFileSync(chemin, "utf8"));
      if (urls.length) fautifs.push(`${relative(BUILD, chemin)} : ${[...new Set(urls)].join(", ")}`);
    }
    expect(fautifs, `URL externes trouvees :\n${fautifs.join("\n")}`).toEqual([]);
  });

  it("aucune URL http(s):// externe dans le HTML effectivement servi (page de connexion)", async () => {
    const reponse = await fetch(origin + "/");
    expect(reponse.status).toBe(200);
    const html = await reponse.text();
    expect(html).toContain("/_app/immutable/"); // temoin : construction de production
    // L'adresse du serveur lui-meme n'est pas une ressource externe : on ne la retire qu'ici, pas dans les fichiers du build.
    const externes = urlsExternes(html.replaceAll(origin, ""));
    expect(externes, `URL externes dans le HTML servi : ${externes.join(", ")}`).toEqual([]);
  });
});
