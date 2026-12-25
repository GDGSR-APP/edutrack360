// @vitest-environment jsdom
/*
 * Lot 3 (issue #15) : attributs d'etat STABLES sur les avis de EditeurFiche, et annonce de chaque avis.
 * Les cinq valeurs de `data-etat` sont figees par l'issue : conflit, lecture-seule, copie-locale, mesure-inconnue, rappel.
 * Un avis n'est jamais dans la zone a defilement interne : l'enveloppe collante qui le porte est alors en classe .avis (regle du lot S).
 * Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, racine, saisirEffectif, fetchSimule, echec, fiche, cliquer, brouillonEnStockage, CLE_BROUILLON, REFERENTIEL, vi, flushSync } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

const avis = (etat) => racine().querySelectorAll(`[data-etat="${etat}"]`);
const tous = () => [...racine().querySelectorAll("[data-etat]")].map((e) => e.getAttribute("data-etat"));
/** L'avis est dans l'enveloppe collante en classe .avis : jamais dans la zone a defilement interne (media query du lot S). */
const horsZoneDefilante = (el) => el.closest(".collant")?.classList.contains("avis") === true;

async function provoquer(cause, message, statut) {
  fetchSimule(echec(cause, message, statut));
  monter();
  saisirEffectif("25");
  await vi.advanceTimersByTimeAsync(1200);
  flushSync();
}

describe("EditeurFiche : data-etat des avis (issue #15)", () => {
  it("copie-locale : un seul avis, annonce en alerte, hors de la zone a defilement", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }));
    monter();
    expect(avis("copie-locale")).toHaveLength(1);
    expect(avis("copie-locale")[0].getAttribute("role")).toBe("alert");
    expect(avis("copie-locale")[0].getAttribute("data-testid")).toBe("copie-locale"); // l'ancien repere reste
    expect(horsZoneDefilante(avis("copie-locale")[0])).toBe(true);
    expect(tous()).toEqual(["copie-locale"]);
  });

  it("conflit : un seul avis, annonce en alerte", async () => {
    await provoquer("conflit", "revision perimee");
    expect(avis("conflit")).toHaveLength(1);
    expect(avis("conflit")[0].getAttribute("role")).toBe("alert");
    expect(horsZoneDefilante(avis("conflit")[0])).toBe(true);
    expect(tous()).toEqual(["conflit"]);
  });

  it("lecture-seule (fiche validee ailleurs) : un seul avis, annonce en STATUT (information, pas une alerte)", async () => {
    await provoquer("etat", "fiche validee", 403);
    expect(avis("lecture-seule")).toHaveLength(1);
    expect(avis("lecture-seule")[0].getAttribute("role")).toBe("status");
    expect(avis("lecture-seule")[0].textContent).toContain("Cette fiche vient d'être validée : elle est en lecture seule.");
    expect(horsZoneDefilante(avis("lecture-seule")[0])).toBe(true);
    expect(tous()).toEqual(["lecture-seule"]);
  });

  it("mesure-inconnue : un seul avis, annonce en alerte, la liste des mesures est dedans", () => {
    const ref = structuredClone(REFERENTIEL);
    ref.mesures.push({ code: "mesure-fictive-zz", type: "type-inconnu-zz", position: 9999, stockage: "mesures" });
    monter(fiche(), { referentiel: ref });
    expect(avis("mesure-inconnue")).toHaveLength(1);
    expect(avis("mesure-inconnue")[0].getAttribute("role")).toBe("alert");
    expect(avis("mesure-inconnue")[0].querySelector("ul li").textContent).toContain("mesure-fictive-zz");
    expect(horsZoneDefilante(avis("mesure-inconnue")[0])).toBe(true);
    expect(tous()).toEqual(["mesure-inconnue"]);
  });

  it("rappel : un seul avis, annonce en alerte, l'ancien repere data-testid reste", async () => {
    monter(fiche("direct", { duree_prevue_s: 100 }));
    cliquer("Démarrer la séance");
    await vi.advanceTimersByTimeAsync(10_000);
    flushSync();
    expect(avis("rappel")).toHaveLength(1);
    expect(avis("rappel")[0].getAttribute("role")).toBe("alert");
    expect(avis("rappel")[0].getAttribute("data-testid")).toBe("rappel");
    expect(horsZoneDefilante(avis("rappel")[0])).toBe(true);
  });

  it("aucun avis, aucun data-etat : fiche vierge en mode differe", () => {
    monter(fiche("differe"));
    expect(tous()).toEqual([]);
  });

  it("fiche validee a l'ouverture (editable = false) : pas d'avis de lecture seule (la barre d'etat le dit deja)", () => {
    monter(fiche("direct", { statut: "validee" }), { editable: false });
    expect(avis("lecture-seule")).toHaveLength(0);
  });
});
