/*
 * Accessibilite de la liste /observations : chaque lien « Ouvrir » doit avoir un nom accessible UNIQUE. Sans cela, un lecteur d'ecran
 * annonce une suite de « Ouvrir » identiques et l'utilisateur ne sait pas quelle fiche il ouvre (WCAG 2.4.4 / 2.5.3).
 *
 * Methode : la VRAIE page (portail/src/routes/observations/+page.svelte) est chargee par Vite en rendu serveur, avec les plugins du portail,
 * puis rendue avec des donnees FICTIVES. Les liens sont lus dans le HTML produit. Aucune base, aucun Google, aucun navigateur.
 *
 * Nom accessible d'un lien = son contenu textuel (le texte masque .sr-only en fait partie), ou son aria-label s'il en porte un.
 * Temoin positif : le controle d'unicite est eprouve sur une liste volontairement dupliquee, qu'il DOIT refuser.
 * Prerequis : `npm ci` dans portail/ (la CI le fait). Echoue BRUYAMMENT sinon.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const PORTAIL = join(process.cwd(), "portail");
let vite;

// Donnees entierement fictives (aucun nom reel). Deux fiches le MEME jour, pour le MEME enseignant et la MEME classe, a des heures differentes :
// c'est le cas qui exige l'heure dans le nom.
const fiche = (id, date_seance, horaire, enseignant, discipline, classe, extra = {}) => ({
  id,
  date_seance,
  horaire,
  enseignant,
  discipline,
  classe,
  mode: "direct",
  statut: "brouillon",
  hors_delai: false,
  reouverture_demandee: false,
  mienne: true,
  ...extra,
});
const OBSERVATIONS = [
  fiche("11111111-1111-4111-8111-111111111111", "2026-12-16", "09:30:00", "Enseignant Fictif A", "Mathématiques", "3AC-1"),
  fiche("22222222-2222-4222-8222-222222222222", "2026-12-16", "14:00:00", "Enseignant Fictif A", "Mathématiques", "3AC-1"),
  fiche("33333333-3333-4333-8333-333333333333", "2026-12-15", "08:00:00", "Enseignant Fictif B", "Français", "2AC-2", { statut: "valide", hors_delai: true }),
  fiche("44444444-4444-4444-8444-444444444444", "2026-12-01", null, null, "Physique", null, { reouverture_demandee: true, mienne: false }),
];

/** Rend la page avec ces observations ; renvoie le HTML. */
async function rendre(observations) {
  const { default: Page } = await vite.ssrLoadModule("/src/routes/observations/+page.svelte");
  const { render } = await vite.ssrLoadModule("svelte/server");
  return render(Page, {
    props: { data: { peutCreer: false, affectations: [], observations, aujourdhui: "2026-12-16" }, form: null },
  }).body;
}

const compacter = (s) =>
  s
    .replace(/<!--.*?-->/gs, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&middot;/g, "·")
    .replace(/\s+/g, " ")
    .trim();

/** Liens « Ouvrir » de la liste : { href, visible, nom }. `visible` exclut le texte .sr-only ; `nom` est le nom accessible complet. */
function liensOuvrir(html) {
  const liens = [];
  for (const m of html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)) {
    const href = /href="([^"]*)"/.exec(m[1])?.[1] ?? "";
    if (!/\/observations\/[^/"]+$/.test(href)) continue;
    const contenu = m[2];
    const visible = compacter(contenu.replace(/<span\b[^>]*class="[^"]*sr-only[^"]*"[^>]*>.*?<\/span>/gs, ""));
    const ariaLabel = /aria-label="([^"]*)"/.exec(m[1])?.[1];
    liens.push({ href, visible, nom: ariaLabel ?? compacter(contenu) });
  }
  return liens;
}

/** Noms portes par plus d'un lien. */
const doublons = (liens) => {
  const vus = new Map();
  for (const l of liens) vus.set(l.nom, (vus.get(l.nom) ?? 0) + 1);
  return [...vus].filter(([, n]) => n > 1).map(([nom, n]) => `${n} x « ${nom} »`);
};

describe("controle d'unicite (temoin positif)", () => {
  it("signale deux liens de meme nom, et rien quand ils different", () => {
    expect(doublons([{ nom: "Ouvrir" }, { nom: "Ouvrir" }, { nom: "Ouvrir" }])).toEqual(["3 x « Ouvrir »"]);
    expect(doublons([{ nom: "Ouvrir la fiche A" }, { nom: "Ouvrir la fiche B" }])).toEqual([]);
  });
});

describe("/observations : nom accessible de chaque lien « Ouvrir »", () => {
  beforeAll(async () => {
    if (!existsSync(join(PORTAIL, "node_modules", "vite", "package.json")))
      throw new Error("portail/node_modules absent : lancer `npm ci --prefix portail` avant cette suite.");
    const { createServer } = await import(pathToFileURL(join(PORTAIL, "node_modules", "vite", "dist", "node", "index.js")).href);
    vite = await createServer({ root: PORTAIL, appType: "custom", logLevel: "error", server: { middlewareMode: true, watch: null } });
  }, 120_000);

  afterAll(async () => {
    await vite?.close();
  });

  it("temoin : un lien par fiche est bien trouve dans la liste", async () => {
    const liens = liensOuvrir(await rendre(OBSERVATIONS));
    expect(liens).toHaveLength(OBSERVATIONS.length);
  });

  it("l'apparence visible ne change pas : le texte visible reste « Ouvrir »", async () => {
    for (const l of liensOuvrir(await rendre(OBSERVATIONS))) expect(l.visible).toBe("Ouvrir");
  });

  it("le nom accessible commence par le texte visible (WCAG 2.5.3)", async () => {
    for (const l of liensOuvrir(await rendre(OBSERVATIONS))) expect(l.nom.startsWith("Ouvrir")).toBe(true);
  });

  it("deux liens de la liste n'ont jamais le meme nom accessible", async () => {
    const liens = liensOuvrir(await rendre(OBSERVATIONS));
    expect(doublons(liens), `noms accessibles en double :\n${liens.map((l) => `- ${l.nom}`).join("\n")}`).toEqual([]);
  });

  it("le nom identifie la fiche : date, heure, enseignant, discipline et classe (et reste lisible quand des champs manquent)", async () => {
    const noms = liensOuvrir(await rendre(OBSERVATIONS)).map((l) => l.nom);
    expect(noms[0]).toBe("Ouvrir la fiche du 16 décembre 2026 à 9 h 30, Enseignant Fictif A, Mathématiques · 3AC-1");
    expect(noms[1]).toBe("Ouvrir la fiche du 16 décembre 2026 à 14 h 00, Enseignant Fictif A, Mathématiques · 3AC-1");
    expect(noms[3]).toBe("Ouvrir la fiche du 1er décembre 2026, enseignant non renseigné, Physique · classe non renseignée");
  });
});
