/*
 * Protection CSRF du portail, contre une CONSTRUCTION DE PRODUCTION.
 *
 * Pourquoi pas le serveur de dev : SvelteKit n'applique PAS le controle d'origine
 * en mode dev (`if (!__SVELTEKIT_DEV__)` dans respond.js). Un test joue contre
 * `vite dev` passerait a vide - cette suite construit donc le portail
 * (`vite build`, adapter-node) et lance `node build`.
 *
 * Chaque refus (403) est precede d'un temoin positif : le meme POST avec l'origine
 * legitime doit etre ACCEPTE (303). Sans lui, un 403 pourrait venir d'une autre
 * cause (serveur mal configure) et le test serait vert pour la mauvaise raison.
 *
 * Aucune base ni Google : l'action `logout` ne touche ni l'un ni l'autre.
 * Prerequis : `npm ci` dans portail/ (la CI le fait). Echoue BRUYAMMENT sinon.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

const PORTAIL = join(process.cwd(), "portail");
let serveur;
let sortie = "";
let origin;

function portLibre() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

const envPortail = (port) => ({
  ...process.env,
  NODE_ENV: "production",
  HOST: "127.0.0.1",
  PORT: String(port),
  ORIGIN: `http://127.0.0.1:${port}`, // adapter-node : origine "propre" servant au controle CSRF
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

beforeAll(async () => {
  if (!existsSync(join(PORTAIL, "node_modules", "vite", "bin", "vite.js")))
    throw new Error("portail/node_modules absent : lancer `npm ci --prefix portail` avant cette suite.");
  const port = await portLibre();
  origin = `http://127.0.0.1:${port}`;
  const env = envPortail(port);

  rmSync(join(PORTAIL, "build"), { recursive: true, force: true });
  const build = spawnSync(process.execPath, [join(PORTAIL, "node_modules", "vite", "bin", "vite.js"), "build"], {
    cwd: PORTAIL,
    env,
    encoding: "utf8",
  });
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

const formulaire = (action, headers = {}) =>
  fetch(`${origin}/?/${action}`, {
    method: "POST",
    redirect: "manual",
    headers: { Accept: "text/html", "Content-Type": "application/x-www-form-urlencoded", ...headers },
    body: "",
  });

describe("CSRF - construction de production", () => {
  it("temoin : le serveur teste est bien une CONSTRUCTION DE PRODUCTION, pas `vite dev`", async () => {
    const html = await (await fetch(origin + "/")).text();
    // Production : ressources hachees servies depuis /_app/immutable/.
    expect(html).toContain("/_app/immutable/");
    // Dev : marqueur injecte par SvelteKit et client Vite (HMR). Leur presence
    // signifie que le controle CSRF est desactive et que ce test ne prouve rien.
    expect(html).not.toContain("__sveltekit_dev");
    expect(html).not.toContain("/@vite/client");
    expect(existsSync(join(PORTAIL, "build", "index.js"))).toBe(true);
  });

  it("temoin : le portail construit repond et sert la page de connexion", async () => {
    const r = await fetch(origin + "/");
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("Se connecter avec Google Workspace");
  });

  it("temoin : un POST de formulaire d'ORIGINE LEGITIME est accepte (303)", async () => {
    const r = await formulaire("logout", { Origin: origin });
    expect(r.status).toBe(303);
  });

  it("refuse (403) un POST dont l'Origin est hostile", async () => {
    const r = await formulaire("logout", { Origin: "http://evil.example" });
    expect(r.status).toBe(403);
    expect(await r.text()).toContain("Cross-site");
  });

  it("refuse (403) un POST sans en-tete Origin", async () => {
    expect((await formulaire("logout")).status).toBe(403);
  });

  it("refuse (403) une origine locale d'un AUTRE port", async () => {
    const autre = origin.replace(/:\d+$/, ":1");
    expect((await formulaire("logout", { Origin: autre })).status).toBe(403);
  });

  it("refuse (403) l'action de login depuis une origine hostile, sans poser de cookie de flux", async () => {
    const r = await formulaire("login", { Origin: "http://evil.example" });
    expect(r.status).toBe(403);
    expect(r.headers.get("set-cookie")).toBeNull();
  });
});

describe("/admin/import - construction de production (aucune base requise : le refus precede tout acces)", () => {
  const importPost = (action, headers = {}) => {
    const fd = new FormData();
    fd.set("fichier", new Blob(["x"]), "x.xlsx");
    return fetch(`${origin}/admin/import?/${action}`, { method: "POST", redirect: "manual", headers: { Accept: "text/html", ...headers }, body: fd });
  };

  it("sans session, la page redirige vers l'accueil (303), sans erreur ni acces a la base", async () => {
    const r = await fetch(origin + "/admin/import", { redirect: "manual" });
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/");
  });

  it("temoin : un POST multipart d'origine legitime est traite (redirige faute de session), il n'est pas rejete par CSRF", async () => {
    const r = await importPost("apercu", { Origin: origin });
    expect(r.status).toBe(303);
  });

  it("refuse (403) l'envoi d'un fichier depuis une origine hostile, pour les deux actions", async () => {
    for (const action of ["apercu", "appliquer"]) {
      const r = await importPost(action, { Origin: "http://evil.example" });
      expect(r.status, action).toBe(403);
    }
  });
});

describe("instance unique - le portail construit REFUSE de demarrer s'il est configure pour plus d'une instance", () => {
  const demarrer = async (surcharge) => {
    const port = await portLibre();
    const env = { ...envPortail(port), ...surcharge };
    for (const [k, v] of Object.entries(surcharge)) if (v === undefined) delete env[k];
    const p = spawn(process.execPath, ["build"], { cwd: PORTAIL, env });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    const fin = await new Promise((resolve) => {
      const t = setTimeout(() => { p.kill(); resolve("encore-actif"); }, 8000);
      p.on("exit", (code) => { clearTimeout(t); resolve(code); });
    });
    return { fin, out };
  };

  it("PORTAIL_INSTANCES absent : echec au demarrage, message explicite", async () => {
    const r = await demarrer({ PORTAIL_INSTANCES: undefined });
    expect(r.fin).not.toBe("encore-actif");
    expect(r.fin).not.toBe(0);
    expect(r.out).toContain("PORTAIL_INSTANCES");
  }, 30_000);

  it("PORTAIL_INSTANCES=2 : echec au demarrage", async () => {
    const r = await demarrer({ PORTAIL_INSTANCES: "2" });
    expect(r.fin).not.toBe("encore-actif");
    expect(r.fin).not.toBe(0);
    expect(r.out).toContain("instance unique");
  }, 30_000);

  it("WEB_CONCURRENCY=4 ou instance pm2 supplementaire : echec au demarrage meme avec PORTAIL_INSTANCES=1", async () => {
    for (const surcharge of [{ WEB_CONCURRENCY: "4" }, { NODE_APP_INSTANCE: "1" }]) {
      const r = await demarrer(surcharge);
      expect(r.fin, JSON.stringify(surcharge)).not.toBe("encore-actif");
      expect(r.fin, JSON.stringify(surcharge)).not.toBe(0);
    }
  }, 60_000);

  it("TEMOIN : avec PORTAIL_INSTANCES=1 le meme serveur demarre (et repond), le refus vient bien de la declaration", async () => {
    const r = await demarrer({});
    expect(r.fin).toBe("encore-actif");
  }, 30_000);
});
