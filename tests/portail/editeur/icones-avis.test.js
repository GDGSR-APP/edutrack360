// @vitest-environment jsdom
/*
 * Lot 3 (issue #15) : chaque etat de la barre d'etat et chaque avis de EditeurFiche porte une ICONE ET un TEXTE (jamais la couleur seule).
 * L'icone est decorative (aria-hidden, non focalisable) : le sens est porte par le texte, lu par les lecteurs d'ecran. Chaque icone porte
 * `data-icone`, repere stable de test. Deux etats differents n'ont jamais la meme icone. Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, racine, etat, saisirEffectif, fetchSimule, succes, echec, fiche, cliquer, brouillonEnStockage, CLE_BROUILLON, REFERENTIEL, vi, flushSync } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

const barre = () => racine().querySelector('[data-testid="etat-enregistrement"]');
const iconeDe = (el) => el.querySelector("svg.icone");

function verifierIcone(el) {
  const svg = iconeDe(el);
  expect(svg, "icone absente").not.toBeNull();
  expect(svg.getAttribute("aria-hidden")).toBe("true");
  expect(svg.getAttribute("focusable")).toBe("false");
  expect(svg.getAttribute("data-icone")).toMatch(/^[a-z]+$/);
  expect(svg.querySelectorAll("path, circle, rect").length).toBeGreaterThan(0);
  return svg.getAttribute("data-icone");
}

/** Chaque etat de la barre : [nom, scenario qui l'amene, texte attendu]. */
const ETATS_BARRE = [
  ["inactif", async () => { monter(fiche("differe")); }, "Aucune modification"],
  ["modifie", async () => { fetchSimule(succes()); monter(); saisirEffectif("25"); }, "Non enregistré"],
  ["enregistrement", async () => { fetchSimule(() => new Promise(() => {})); monter(); saisirEffectif("25"); await vi.advanceTimersByTimeAsync(1200); flushSync(); }, "Enregistrement…"],
  ["enregistre", async () => { fetchSimule(succes()); monter(); saisirEffectif("25"); await vi.advanceTimersByTimeAsync(1200); flushSync(); }, /^Enregistré à /],
  ["erreur", async () => { fetchSimule(() => { throw new Error("reseau coupe"); }); monter(); saisirEffectif("25"); await vi.advanceTimersByTimeAsync(1200); flushSync(); }, "Non enregistré : nouvel essai en cours"],
  ["conflit", async () => { fetchSimule(echec("conflit")); monter(); saisirEffectif("25"); await vi.advanceTimersByTimeAsync(1200); flushSync(); }, "Non enregistré : la fiche a été modifiée ailleurs"],
  ["lecture_seule", async () => { monter(fiche("direct", { statut: "validee" }), { editable: false }); }, "Fiche validée : lecture seule"],
];

describe("EditeurFiche : la barre d'etat porte une icone ET un texte pour chaque etat", () => {
  const vues = {};
  for (const [nom, scenario, texte] of ETATS_BARRE) {
    it(`${nom} : icone decorative + texte`, async () => {
      await scenario();
      if (texte instanceof RegExp) expect(etat()).toMatch(texte);
      else expect(etat()).toBe(texte);
      vues[nom] = verifierIcone(barre());
      expect(barre().textContent.trim().length).toBeGreaterThan(0);
    });
  }
  it("deux etats differents n'ont jamais la meme icone (le sens ne tient pas a la couleur)", () => {
    expect(Object.keys(vues).sort()).toEqual(ETATS_BARRE.map((e) => e[0]).sort());
    expect(new Set(Object.values(vues)).size).toBe(ETATS_BARRE.length);
  });
  it("la barre garde son role de statut et son annonce polie", () => {
    monter(fiche("differe"));
    expect(barre().getAttribute("role")).toBe("status");
    expect(barre().getAttribute("aria-live")).toBe("polite");
  });
});

describe("EditeurFiche : chaque avis porte une icone ET un texte", () => {
  const avis = (e) => racine().querySelector(`[data-etat="${e}"]`);
  const icones = {};

  it("copie-locale", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }));
    monter();
    icones["copie-locale"] = verifierIcone(avis("copie-locale"));
    expect(avis("copie-locale").textContent).toContain("Des modifications de cet appareil n'ont pas été enregistrées");
  });
  it("conflit", async () => {
    fetchSimule(echec("conflit"));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    icones.conflit = verifierIcone(avis("conflit"));
    expect(avis("conflit").textContent).toContain("Cette fiche a été modifiée ailleurs");
  });
  it("lecture-seule", async () => {
    fetchSimule(echec("etat", "fiche validee", 403));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    icones["lecture-seule"] = verifierIcone(avis("lecture-seule"));
    expect(avis("lecture-seule").textContent).toContain("en lecture seule");
  });
  it("mesure-inconnue", () => {
    const ref = structuredClone(REFERENTIEL);
    ref.mesures.push({ code: "mesure-fictive-zz", type: "type-inconnu-zz", position: 9999, stockage: "mesures" });
    monter(fiche(), { referentiel: ref });
    icones["mesure-inconnue"] = verifierIcone(avis("mesure-inconnue"));
    expect(avis("mesure-inconnue").textContent).toContain("Mesures que cet écran ne sait pas afficher");
  });
  it("rappel", async () => {
    monter(fiche("direct", { duree_prevue_s: 100 }));
    cliquer("Démarrer la séance");
    await vi.advanceTimersByTimeAsync(10_000);
    flushSync();
    icones.rappel = verifierIcone(avis("rappel"));
    expect(avis("rappel").textContent).toContain("à saisir");
  });
  it("deux avis differents n'ont jamais la meme icone", () => {
    expect(Object.keys(icones).sort()).toEqual(["conflit", "copie-locale", "lecture-seule", "mesure-inconnue", "rappel"]);
    expect(new Set(Object.values(icones)).size).toBe(5);
  });
  it("les boutons des avis restent de vrais boutons accessibles au clavier (aucun tabindex negatif, aucune icone focalisable)", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }));
    monter();
    for (const b of avis("copie-locale").querySelectorAll("button")) {
      expect(b.tagName).toBe("BUTTON");
      expect(b.getAttribute("tabindex")).toBeNull();
    }
    expect(avis("copie-locale").querySelectorAll("svg[focusable='true'], svg:not([focusable])")).toHaveLength(0);
  });
});
