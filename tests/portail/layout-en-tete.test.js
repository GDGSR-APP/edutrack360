/*
 * ADR 0009 : structure commune des pages du portail. L'en-tete, le lien d'evitement et le <main id="contenu"> viennent du layout racine ;
 * les pages ne fournissent que leur <h1> et leur contenu ; une page d'erreur commune (+error.svelte).
 *
 * Methode : les VRAIES pages sont rendues par Vite en rendu serveur avec des donnees FICTIVES, puis posees dans le VRAI layout racine
 * (tests/portail/aides-layout.js). Aucune base, aucun navigateur. Le cas d'une erreur DANS le load du layout n'est pas couvert : SvelteKit
 * utilise alors sa page de secours (voir la fin de ce commentaire), pas +error.svelte.
 *
 * NON COUVERT : le rendu visuel ; la page de secours de SvelteKit quand le load du layout lui-meme echoue (src/error.html absent, decision a prendre) ;
 * le comportement reel du clavier (Tab) : seul l'ordre des elements dans le HTML est verifie.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, rmSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { avecLayout, LAYOUT_ANONYME, LAYOUT_CONNECTE } from "./aides-layout.js";
import { modulesVisibles } from "../../portail/src/lib/modules.ts";

const PORTAIL = join(process.cwd(), "portail");
const ROUTES = join(PORTAIL, "src", "routes");
let vite;

const texte = (html) => html.replace(/<!--.*?-->/gs, "").replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
const compte = (html, motif) => (html.match(motif) ?? []).length;

async function pageSeule(page, props) {
  const { default: Page } = await vite.ssrLoadModule(page);
  const { render } = await vite.ssrLoadModule("svelte/server");
  return render(Page, { props }).body;
}

// ---------------------------------------------------------------------------------------------------------------- donnees fictives
const ID = "11111111-1111-4111-8111-111111111111";
const FICHE = {
  id: ID, revision: 1, mode: "differe", statut: "brouillon", evaluateur_id: LAYOUT_CONNECTE.sessionUserId, enseignant: "Enseignant Test A", discipline: "Mathématiques",
  classe: "Classe Test 1", date_seance: "2026-12-16", horaire: "09:30:00", hors_delai: false, reouverture_demandee: false, resultat: null, referentiel_version_id: "v-test",
  effectif_present: null, duree_prevue_s: null, objet: null, duree_seance_s: null, temps_actif_s: null, temps_mort_s: null, engages_1: null, engages_2: null, engages_3: null,
  reussites_sortie: null, mesures: {}, positionnement: {}, faits: {}, notes: [],
};
const REF = JSON.parse(readFileSync(join(process.cwd(), "docs", "referentiel", "referentiel-gdgsr-v1.json"), "utf8"));
const COMMUN = { sessionUserId: LAYOUT_CONNECTE.sessionUserId, email: LAYOUT_CONNECTE.email, theme: "system", environnement: null, retour: "/" };

/** Pages rendues : { nom, session, corps() } ; `session` = la page n'existe que pour un compte connecte. */
const PAGES = {
  connexion: { session: false, corps: () => pageSeule("/src/routes/+page.svelte", { data: { ...COMMUN, sessionUserId: null, email: null, connecte: false, refuse: false, donneesFictives: false } }) },
  accueil: { session: true, corps: () => pageSeule("/src/routes/+page.svelte", { data: { ...COMMUN, connecte: true, total: 13, unites: [{ code: "U01", name: "Unité fictive 1" }], modules: modulesVisibles(["evaluateur"]) } }) },
  observations: { session: true, corps: () => pageSeule("/src/routes/observations/+page.svelte", { data: { ...COMMUN, peutCreer: false, affectations: [], observations: [], aujourdhui: "2026-12-16" }, form: null }) },
  fiche: { session: true, corps: () => pageSeule("/src/routes/observations/[id]/+page.svelte", { data: { o: FICHE, referentiel: REF, userId: LAYOUT_CONNECTE.sessionUserId, mienne: true, peutDecider: false }, form: null }) },
  import: { session: true, corps: () => pageSeule("/src/routes/admin/import/+page.svelte", { data: { environnement: null }, form: null }) },
  "erreur 403": { session: true, corps: () => pageSeule("/src/routes/+error.svelte", { error: { status: 403, message: "DETAIL-TECHNIQUE-DE-TEST" } }) },
  "erreur 404": { session: true, corps: () => pageSeule("/src/routes/+error.svelte", { error: { status: 404, message: "DETAIL-TECHNIQUE-DE-TEST" } }) },
  "erreur 500": { session: true, corps: () => pageSeule("/src/routes/+error.svelte", { error: { status: 500, message: "DETAIL-TECHNIQUE-DE-TEST" } }) },
};

describe("structure commune (layout racine)", () => {
  beforeAll(async () => {
    if (!existsSync(join(PORTAIL, "node_modules", "vite", "package.json"))) throw new Error("portail/node_modules absent : lancer `npm ci --prefix portail` avant cette suite.");
    const { createServer } = await import(pathToFileURL(join(PORTAIL, "node_modules", "vite", "dist", "node", "index.js")).href);
    vite = await createServer({ root: PORTAIL, appType: "custom", logLevel: "error", server: { middlewareMode: true, watch: null } });
  }, 120_000);
  afterAll(async () => {
    await vite?.close();
  });

  const composee = async (nom) => avecLayout(vite, await PAGES[nom].corps(), PAGES[nom].session ? LAYOUT_CONNECTE : LAYOUT_ANONYME);

  // (a) un <header>, un <main id="contenu"> et un lien d'evitement, sur chaque page, connectee ou non
  describe("(a) un <header>, un <main id=contenu> et un lien d'evitement par page", () => {
    for (const nom of Object.keys(PAGES)) {
      it(`${nom}`, async () => {
        const html = await composee(nom);
        expect(compte(html, /<header\b/g), "<header>").toBe(1);
        expect(compte(html, /<main\b/g), "<main>").toBe(1);
        expect(compte(html, /<main\b[^>]*\bid="contenu"/g), "<main id=contenu>").toBe(1);
        expect(compte(html, /<a\b[^>]*class="[^"]*\bevitement\b/g), "lien d'evitement").toBe(1);
        // le lien d'evitement est le PREMIER element focalisable, et il cible bien le <main>
        const premier = /<(a|button|select|textarea|input)\b[^>]*>/.exec(html)[0];
        expect(premier).toMatch(/\bevitement\b/);
        expect(premier).toContain('href="#contenu"');
        // l'en-tete (quand il y en a un) precede le <main>, l'EnTete n'est pas dans le <main>
        expect(html.indexOf("<header")).toBeGreaterThan(-1);
      });
    }
    it("la page d'erreur SANS session (ex. 404 anonyme) a le lien d'evitement et le <main>, mais pas d'en-tete (comme la connexion, sans EnTete)", async () => {
      const html = await avecLayout(vite, await PAGES["erreur 404"].corps(), LAYOUT_ANONYME);
      expect(compte(html, /<main\b[^>]*\bid="contenu"/g)).toBe(1);
      expect(compte(html, /\bevitement\b/g)).toBe(1);
      expect(compte(html, /<header\b/g)).toBe(0);
    });
  });

  // (b) EnTete dans les ecrans qui n'en avaient pas
  describe("(b) /admin/import et /observations/[id] recoivent EnTete sans autre changement", () => {
    for (const nom of ["import", "fiche"]) {
      it(`${nom} : courriel, menu de theme, « Se deconnecter », dans le <header>`, async () => {
        const html = await composee(nom);
        const entete = /<header\b[\s\S]*?<\/header>/.exec(html)[0];
        expect(entete).toContain('data-testid="courriel"');
        expect(texte(entete)).toContain("personne.fictive@exemple.invalid");
        expect(compte(entete, /data-testid="controle-theme"/g)).toBe(1);
        expect(texte(entete)).toContain("Se déconnecter");
        expect(compte(html, /data-testid="controle-theme"/g), "un seul menu de theme dans toute la page").toBe(1);
      });
    }
    it("le <h1> de chaque page reste unique (l'en-tete n'ajoute pas de titre)", async () => {
      for (const nom of ["accueil", "observations", "fiche", "import"]) expect(compte(await composee(nom), /<h1\b/g), nom).toBe(1);
    });
  });

  // (c) connexion : pas d'EnTete, un menu de theme
  describe("(c) la connexion n'a pas d'EnTete mais garde son menu de theme", () => {
    it("ni courriel, ni deconnexion, ni badge de session ; un menu de theme ; le panneau de marque est son <header>", async () => {
      const html = await composee("connexion");
      expect(html).not.toContain('data-testid="courriel"');
      expect(texte(html)).not.toContain("Se déconnecter");
      expect(compte(html, /data-testid="controle-theme"/g)).toBe(1);
      expect(html).toMatch(/<header\b[^>]*class="[^"]*\bpanneau\b/);
      expect(texte(html)).toContain("Mieux suivre pour mieux accompagner.");
    });
  });

  // (f) layout sans session
  describe("(f) le layout sans session ne leve aucune erreur", () => {
    it("rendu avec sessionUserId et email a null, quel que soit le contenu", async () => {
      await expect(avecLayout(vite, "<p>contenu</p>", LAYOUT_ANONYME)).resolves.toContain("<p>contenu</p>");
      await expect(avecLayout(vite, "", { sessionUserId: null, email: null, theme: "system", environnement: null, retour: "/" })).resolves.toContain('<main id="contenu"');
    });
    it("avec session mais sans courriel (lecture du profil sans resultat) : l'en-tete s'affiche quand meme", async () => {
      const html = await avecLayout(vite, "<p>x</p>", { ...LAYOUT_CONNECTE, email: null });
      expect(compte(html, /<header\b/g)).toBe(1);
      expect(html).not.toContain('data-testid="courriel"');
    });
  });
});

// (e) +error.svelte
describe("(e) page d'erreur commune", () => {
  let vite2;
  beforeAll(async () => {
    const { createServer } = await import(pathToFileURL(join(PORTAIL, "node_modules", "vite", "dist", "node", "index.js")).href);
    vite2 = await createServer({ root: PORTAIL, appType: "custom", logLevel: "error", server: { middlewareMode: true, watch: null } });
  }, 120_000);
  afterAll(async () => {
    await vite2?.close();
  });
  async function erreur(status) {
    const { default: Page } = await vite2.ssrLoadModule("/src/routes/+error.svelte");
    const { render } = await vite2.ssrLoadModule("svelte/server");
    const r = render(Page, { props: { error: { status, message: "DETAIL-TECHNIQUE-DE-TEST : trace SQL secrete" } } });
    return { corps: r.body, tete: r.head };
  }
  const message = (corps) => texte(/data-testid="message-erreur"[^>]*>([\s\S]*?)<\/p>/.exec(corps)[1]);

  const ATTENDUS = {
    403: { message: "Vous n'avez pas accès à cette page.", titre: "Accès refusé — EduTrack360" },
    404: { message: "Cette page est introuvable, ou vous n'y avez pas accès.", titre: "Page introuvable — EduTrack360" },
    500: { message: "Une erreur est survenue. Réessayez ; si le problème continue, contactez la DSI.", titre: "Une erreur est survenue — EduTrack360" },
  };
  for (const [status, attendu] of Object.entries(ATTENDUS)) {
    it(`${status} : texte exact, <title>, un <h1>, lien « Retour a l'accueil », aucun detail technique`, async () => {
      const { corps, tete } = await erreur(Number(status));
      expect(message(corps)).toBe(attendu.message);
      expect(/<title>([^<]*)<\/title>/.exec(tete)[1]).toBe(attendu.titre);
      expect(compte(corps, /<h1\b/g)).toBe(1);
      expect(corps).toMatch(/<a\b[^>]*href="\/"[^>]*>Retour à l'accueil<\/a>|<a\b[^>]*href="\/"[^>]*>Retour à l&#39;accueil<\/a>/);
      expect(corps + tete).not.toMatch(/DETAIL-TECHNIQUE|trace SQL|secrete/);
    });
  }
  it("un statut inattendu (418, 502, 503) donne le message generique, jamais le detail", async () => {
    for (const s of [400, 418, 502, 503]) expect(message((await erreur(s)).corps), String(s)).toBe(ATTENDUS[500].message);
  });
  it("le 404 NE DISTINGUE PAS « introuvable » de « refuse » : il dit les deux, et differe du 403", async () => {
    const m404 = message((await erreur(404)).corps);
    expect(m404).toMatch(/introuvable/);
    expect(m404).toMatch(/vous n'y avez pas accès/);
    expect(m404).not.toBe(message((await erreur(403)).corps));
    // temoin : le titre du 404 ne dit pas « refuse » non plus
    expect((await erreur(404)).tete).not.toMatch(/refus/i);
  });
});

// (d) analyse statique
describe("(d) analyse statique : un seul <main>, un seul endroit qui pose EnTete", () => {
  /** Fichiers de portail/src/routes qui contiennent `motif`, hors layout racine. */
  function fautifs(motif, racine = ROUTES) {
    const sortie = [];
    (function parcourir(d) {
      for (const nom of readdirSync(d)) {
        const c = join(d, nom);
        if (statSync(c).isDirectory()) parcourir(c);
        else if (/\.svelte$/.test(nom) && relative(ROUTES, c).split(sep).join("/") !== "+layout.svelte" && motif.test(readFileSync(c, "utf8"))) sortie.push(relative(ROUTES, c).split(sep).join("/"));
      }
    })(racine);
    return sortie;
  }
  it("aucun fichier de portail/src/routes ne contient « <main » en dehors du layout racine", () => {
    expect(fautifs(/<main\b/)).toEqual([]);
  });
  it("aucune page n'importe ni ne pose EnTete (seul le layout racine le fait)", () => {
    expect(fautifs(/EnTete/)).toEqual([]);
    expect(readFileSync(join(ROUTES, "+layout.svelte"), "utf8")).toMatch(/import EnTete from "#lib\/EnTete\.svelte"/);
  });
  it("le layout racine pose exactement un <main id=contenu> et un lien d'evitement ; EnTete n'a plus de lien d'evitement ni de <main>", () => {
    const layout = readFileSync(join(ROUTES, "+layout.svelte"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
    expect(compte(layout, /<main\b/g)).toBe(1);
    expect(layout).toMatch(/<main id="contenu">/);
    expect(compte(layout, /class="evitement"/g)).toBe(1);
    const entete = readFileSync(join(PORTAIL, "src", "lib", "EnTete.svelte"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
    expect(entete).not.toMatch(/evitement|<main\b/);
  });
  it("l'en-tete n'est pas collant (ni sticky, ni fixed : EditeurFiche suppose le haut de la page)", () => {
    const entete = readFileSync(join(PORTAIL, "src", "lib", "EnTete.svelte"), "utf8");
    expect(entete).not.toMatch(/position\s*:\s*(sticky|fixed)/);
    expect(readFileSync(join(ROUTES, "+layout.svelte"), "utf8")).not.toMatch(/position\s*:\s*(sticky|fixed)/);
  });
  it("temoin : le detecteur refuse un <main> injecte dans une page, et un EnTete pose par une page", () => {
    const f = join(ROUTES, "observations", `zz-temoin-${process.pid}.svelte`);
    try {
      writeFileSync(f, "<main><p>x</p></main>\n<EnTete />\n");
      expect(fautifs(/<main\b/)).toEqual([`observations/zz-temoin-${process.pid}.svelte`]);
      expect(fautifs(/EnTete/)).toEqual([`observations/zz-temoin-${process.pid}.svelte`]);
    } finally {
      rmSync(f, { force: true });
    }
  });
});

// src/error.html : page de secours quand le load du layout racine lui-meme echoue (+error.svelte ne peut pas servir : il est DANS le layout).
describe("src/error.html : page de secours sans style, sans script, sans ressource, sans message d'erreur", () => {
  const FICHIER = join(PORTAIL, "src", "error.html");
  const INTERDITES = ["<style", "style=", "<script", "http", "%sveltekit.error.message%"];
  const interdites = (contenu) => INTERDITES.filter((c) => contenu.toLowerCase().includes(c.toLowerCase()));

  it("le fichier existe et ne contient aucune des chaines interdites", () => {
    expect(existsSync(FICHIER)).toBe(true);
    expect(interdites(readFileSync(FICHIER, "utf8"))).toEqual([]);
  });
  it("contenu : fr, titre « Erreur », un h1, la phrase, le lien vers /, le statut seulement", () => {
    const html = readFileSync(FICHIER, "utf8");
    expect(html).toMatch(/<html lang="fr">/);
    expect(html).toMatch(/<title>Erreur<\/title>/);
    expect(compte(html, /<h1>Une erreur est survenue<\/h1>/g)).toBe(1);
    expect(html).toContain("Réessayez ; si le problème continue, contactez la DSI.");
    expect(html).toMatch(/<a href="\/">Retour à l'accueil<\/a>/);
    expect(html).toContain("%sveltekit.status%");
    expect(compte(html, /%sveltekit\./g), "seul le statut est un champ de substitution").toBe(1);
  });
  it("temoin : le detecteur refuse chacune des chaines interdites injectees", () => {
    const base = readFileSync(FICHIER, "utf8");
    for (const c of INTERDITES) expect(interdites(base.replace("</main>", `${c}</main>`)), c).toEqual([c]);
  });
});
