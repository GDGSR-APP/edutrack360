/*
 * Accueil piloté par un registre de modules (ADR 0008).
 *
 * Regle : la visibilite d'un module est decidee COTE SERVEUR (fonction `load`), jamais par CSS ou `hidden` : un profil sans droit ne recoit pas le
 * module dans le HTML. Ici : la table de visibilite (portail/src/lib/modules.ts), le fait que seul le `load` filtre, et le badge d'environnement.
 * (Le HTML rendu de l'accueil pour chaque profil est teste dans la seconde partie de ce fichier.)
 *
 * PROVISOIRE : la matrice des roles n'est pas signee ; ce test verrouille la matrice ACTUELLE du code, pas une decision.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { MODULES, VISIBILITE, modulesVisibles } from "../../portail/src/lib/modules.ts";
import { environnementAffiche } from "../../portail/src/lib/environnement.ts";

const lire = (...chemin) => readFileSync(join(process.cwd(), "portail", "src", ...chemin), "utf8");
const ids = (roles) => modulesVisibles(roles).map((m) => m.id);

describe("registre de modules : visibilite par role", () => {
  it("evaluateur, direction pedagogique, cellule centrale : le module Evaluations seulement", () => {
    for (const r of ["evaluateur", "direction_pedagogique", "cellule_centrale"]) expect(ids([r]), r).toEqual(["evaluations"]);
  });

  it("le garde de /observations n'exige qu'une session : tout compte connecte voit le module A, meme sans role", () => {
    expect(ids([])).toEqual(["evaluations"]);
    expect(lire("routes", "observations", "+page.server.ts")).toMatch(/if \(!locals\.userId\) redirect\(303, "\/"\);/);
  });

  it("admin_fonctionnel_central : les quatre, dans l'ordre du registre", () => {
    expect(ids(["admin_fonctionnel_central"])).toEqual(["evaluations", "absences", "notes", "audit"]);
  });

  it("un role inconnu ne donne rien de plus (liste blanche, pas liste noire)", () => {
    expect(ids(["role_invente", "ADMIN_FONCTIONNEL_CENTRAL", "admin"])).toEqual(["evaluations"]);
  });

  it("combinaison de roles : l'admin central garde ses quatre modules", () => {
    expect(ids(["evaluateur", "admin_fonctionnel_central"])).toHaveLength(4);
  });

  it("B, C et D sont « en preparation » et sans adresse (donc jamais un lien) ; A est disponible et mene a /observations", () => {
    const tous = modulesVisibles(["admin_fonctionnel_central"]);
    const parId = Object.fromEntries(tous.map((m) => [m.id, m]));
    expect(parId.evaluations).toMatchObject({ etat: "disponible", href: "/observations", titre: "Évaluations des enseignants" });
    for (const id of ["absences", "notes", "audit"]) expect(parId[id], id).toMatchObject({ etat: "en_preparation", href: null });
    expect(parId.absences.titre).toBe("Absences et discipline");
    expect(parId.notes.titre).toBe("Notes et performance");
    expect(parId.audit.titre).toBe("Audit institutionnel");
  });

  it("quatre modules exactement, et une entree de visibilite pour chacun (aucun module sans regle)", () => {
    expect(MODULES).toHaveLength(4);
    expect(Object.keys(VISIBILITE).sort()).toEqual(MODULES.map((m) => m.id).sort());
  });

  it("renvoie des copies : modifier le resultat ne modifie pas le registre", () => {
    modulesVisibles(["admin_fonctionnel_central"])[0].titre = "modifie";
    expect(MODULES[0].titre).toBe("Évaluations des enseignants");
  });
});

describe("le filtrage vit dans `load`, jamais dans la page", () => {
  const serveur = lire("routes", "+page.server.ts");
  const page = lire("routes", "+page.svelte");

  it("le load de l'accueil calcule les modules visibles a partir des roles lus en base", () => {
    expect(serveur).toContain('from "#lib/modules.ts"');
    expect(serveur).toMatch(/modules:\s*modulesVisibles\(roles\)/);
    expect(serveur).toContain("v_my_roles");
  });

  it("la page n'importe pas le registre, ne connait ni la table de visibilite ni les roles, et ne masque rien", () => {
    expect(page).not.toMatch(/modules\.ts|VISIBILITE|MODULES|admin_fonctionnel_central|roles/);
    // `aria-hidden` (icones decoratives) n'est pas un masquage de module : on cible l'attribut `hidden` seul et les masquages CSS.
    expect(page).not.toMatch(/(?<![\w-])hidden(?![\w-])|display:\s*none|visibility:\s*hidden/);
  });
});

describe("badge d'environnement : jamais en production, jamais en dur", () => {
  it("development et test affichent un badge ; production, absent et inconnu n'en affichent aucun", () => {
    expect(environnementAffiche("development")).toBe("Développement");
    expect(environnementAffiche("test")).toBe("Test");
    for (const v of ["production", undefined, "", "staging", "Production", "PRODUCTION"]) expect(environnementAffiche(v), String(v)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------
// Pages RENDUES : la vraie page (portail/src/routes/+page.svelte) est chargee par Vite en rendu serveur avec des donnees FICTIVES. Aucune base,
// aucun navigateur : on lit le HTML produit.
// ---------------------------------------------------------------------------------------------------------------------------------------
const PORTAIL = join(process.cwd(), "portail");
let vite;

const COMPTE = { sessionUserId: "00000000-0000-4000-8000-000000000001", email: "personne.fictive@exemple.invalid", theme: "system", environnement: null, retour: "/" };
const UNITES = [
  { code: "U01", name: "Unité fictive 1" },
  { code: "U02", name: "Unité fictive 2" },
];

async function rendre(data) {
  const { default: Page } = await vite.ssrLoadModule("/src/routes/+page.svelte");
  const { render } = await vite.ssrLoadModule("svelte/server");
  return render(Page, { props: { data } }).body;
}
const accueil = (roles, extra = {}) => rendre({ ...COMPTE, connecte: true, total: 13, unites: UNITES, modules: modulesVisibles(roles), ...extra });
const connexion = (extra = {}) => rendre({ ...COMPTE, sessionUserId: null, email: null, connecte: false, refuse: false, ...extra });

const texte = (html) => html.replace(/<!--.*?-->/gs, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
const liens = (html) => [...html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)].map((m) => ({ href: /href="([^"]*)"/.exec(m[1])?.[1] ?? "", texte: texte(m[2]) }));

describe("pages rendues", () => {
  beforeAll(async () => {
    if (!existsSync(join(PORTAIL, "node_modules", "vite", "package.json"))) throw new Error("portail/node_modules absent : lancer `npm ci --prefix portail` avant cette suite.");
    const { createServer } = await import(pathToFileURL(join(PORTAIL, "node_modules", "vite", "dist", "node", "index.js")).href);
    vite = await createServer({ root: PORTAIL, appType: "custom", logLevel: "error", server: { middlewareMode: true, watch: null } });
  }, 120_000);
  afterAll(async () => {
    await vite?.close();
  });

  describe("accueil : modules selon le profil", () => {
    it("evaluateur : voit « Evaluations des enseignants », ni « Audit institutionnel » ni « Absences et discipline » ni « Notes et performance »", async () => {
      const html = await accueil(["evaluateur"]);
      expect(html).toContain("Évaluations des enseignants");
      for (const interdit of ["Audit institutionnel", "Absences et discipline", "Notes et performance", "En préparation"]) expect(html, interdit).not.toContain(interdit);
      // ... et les donnees envoyees a la page (serialisees pour l'hydratation) ne les contiennent pas non plus
      const donnees = JSON.stringify(modulesVisibles(["evaluateur"]));
      for (const interdit of ["Audit", "Absences", "Notes et performance"]) expect(donnees, interdit).not.toContain(interdit);
    });

    it("admin_fonctionnel_central : voit les quatre ; les trois « en preparation » ne sont PAS des liens", async () => {
      const html = await accueil(["admin_fonctionnel_central"]);
      for (const m of MODULES) expect(html, m.titre).toContain(m.titre);
      expect(texte(html).match(/En préparation/g)).toHaveLength(3);
      const ls = liens(html);
      expect(ls.some((l) => l.href === "/observations" && l.texte === "Évaluations des enseignants")).toBe(true);
      for (const titre of ["Absences et discipline", "Notes et performance", "Audit institutionnel"]) expect(ls.some((l) => l.texte.includes(titre)), titre).toBe(false);
    });

    it("un compte sans role voit le module A seulement (le garde de /observations n'exige qu'une session)", async () => {
      const html = await accueil([]);
      expect(html).toContain("Évaluations des enseignants");
      expect(html).not.toContain("Audit institutionnel");
    });
  });

  describe("accueil : textes du perimetre repris tels quels", () => {
    it("« X unites sur 13 », la liste des unites et l'encadre hors perimetre", async () => {
      const t = texte(await accueil(["evaluateur"]));
      expect(t).toContain("Périmètre : 2 unités sur 13");
      expect(t).toContain("U01 — Unité fictive 1");
      expect(t).toContain("11 autres unités du réseau : hors de votre périmètre.");
      expect(t).toContain("Aucune donnée, aucun nom, aucune classe de ces unités n'est visible pour ce compte.");
    });
    it("etat vide : aucune unite", async () => {
      const t = texte(await accueil(["evaluateur"], { unites: [] }));
      expect(t).toContain("Périmètre : 0 unité sur 13");
      expect(t).toContain("Aucune unité : aucune donnée n'est visible.");
      expect(t).toContain("Les 13 unités du réseau sont hors de votre périmètre.");
    });
    it("le courriel, le badge d'environnement et la deconnexion sont dans l'en-tete", async () => {
      const html = await accueil(["evaluateur"], { environnement: "Développement" });
      expect(texte(html)).toContain("personne.fictive@exemple.invalid");
      expect(html).toContain('data-testid="environnement"');
      expect(texte(html)).toContain("Se déconnecter");
      expect(await accueil(["evaluateur"])).not.toContain('data-testid="environnement"'); // production : aucun badge
    });
  });

  describe("connexion", () => {
    it("deux parties : slogan et sous-titre a gauche, bouton existant et action ?/login a droite", async () => {
      const html = await connexion();
      const t = texte(html);
      expect(t).toContain("Mieux suivre pour mieux accompagner.");
      expect(t).toContain("La plateforme de pilotage pédagogique du réseau GDGSR.");
      expect(t).toContain("Se connecter avec Google Workspace");
      expect(html).toMatch(/<form[^>]*method="POST"[^>]*action="\?\/login"/);
    });
    it("« Connexion refusee. » n'apparait qu'apres un refus, en role alert (temoin : absent sinon)", async () => {
      expect(texte(await connexion())).not.toContain("Connexion refusée.");
      const html = await connexion({ refuse: true });
      expect(texte(html)).toContain("Connexion refusée.");
      expect(html).toMatch(/role="alert"/);
    });
    it("le badge d'environnement n'apparait que s'il est fourni", async () => {
      expect(await connexion()).not.toContain('data-testid="environnement"');
      expect(await connexion({ environnement: "Test" })).toContain('data-testid="environnement"');
    });
  });

  describe("selecteur de theme", () => {
    it("trois boutons de soumission ; un seul est marque aria-pressed=true, selon le choix en vigueur", async () => {
      for (const [courant, libelle] of [["system", "Système"], ["light", "Clair"], ["dark", "Sombre"]]) {
        const html = await accueil(["evaluateur"], { theme: courant });
        const boutons = [...html.matchAll(/<button\b([^>]*name="theme"[^>]*)>(.*?)<\/button>/gs)].map((m) => ({ attrs: m[1], texte: texte(m[2]) }));
        expect(boutons.map((b) => b.texte), courant).toEqual(["Système", "Clair", "Sombre"]);
        const presses = boutons.filter((b) => /aria-pressed="true"/.test(b.attrs));
        expect(presses.map((b) => b.texte), courant).toEqual([libelle]);
        expect(html).toMatch(/<form[^>]*method="POST"[^>]*action="\/theme"/);
        expect(html).toMatch(/name="retour" value="\/"/);
      }
    });
  });

  describe("accessibilite des deux pages", () => {
    for (const [nom, rendu] of [["connexion", () => connexion()], ["accueil", () => accueil(["admin_fonctionnel_central"])]]) {
      it(`${nom} : lien d'evitement en premier arret de Tab, vers un <main id=contenu> unique`, async () => {
        const html = await rendu();
        const premier = /<(a|button|select|textarea)\b[^>]*>/.exec(html)[0];
        expect(premier).toMatch(/class="[^"]*\bevitement\b/);
        expect(premier).toContain('href="#contenu"');
        expect(html.match(/<main\b[^>]*id="contenu"/g)).toHaveLength(1);
        expect(texte(html)).toContain("Aller au contenu");
      });
      it(`${nom} : un seul h1, un <header> et un <main>, logo « GDGSR », le nom de l'application n'est pas un titre`, async () => {
        const html = await rendu();
        expect(html.match(/<h1\b/g)).toHaveLength(1);
        expect(html.match(/<header\b/g)).toHaveLength(1);
        expect(html.match(/<main\b/g)).toHaveLength(1);
        expect(html).toMatch(/<img[^>]*alt="GDGSR"/);
        expect(html).not.toMatch(/<h[1-6][^>]*>\s*EduTrack360/);
      });
    }
  });

  it("aucune page n'ecrit « environnement de developpement » en dur", () => {
    for (const p of [["routes", "+page.svelte"], ["routes", "observations", "+page.svelte"], ["lib", "EnTete.svelte"]]) expect(lire(...p).toLowerCase(), p.join("/")).not.toContain("environnement de développement");
  });
});
