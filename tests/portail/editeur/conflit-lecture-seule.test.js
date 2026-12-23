// @vitest-environment jsdom
/*
 * Caracterisation de EditeurFiche (issue #13) : conflit de revision, lecture seule (fiche validee), mesure inconnue.
 * Fige le comportement ACTUEL, sans rien corriger. Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, racine, etat, aUnAvis, enveloppeCollante, saisirEffectif, fetchSimule, succes, echec, fiche, boutons, cleDeStockage, REFERENTIEL, CLE_BROUILLON, CLE_CHRONO, chronosEnStockage, vi, flushSync } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

describe("EditeurFiche : conflit de revision", () => {
  async function provoquerConflit() {
    const f = fetchSimule(echec("conflit", "revision perimee"));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    return f;
  }

  it("libelle « modifiée ailleurs », enveloppe en classe .avis, avis avec le bouton « Recharger la fiche »", async () => {
    await provoquerConflit();
    expect(etat()).toBe("Non enregistré : la fiche a été modifiée ailleurs");
    expect(aUnAvis()).toBe(true);
    expect(racine().querySelector('[data-testid="etat-enregistrement"]').classList.contains("alerte")).toBe(true);
    const avis = racine().querySelector(".erreur[role='alert']");
    expect(avis.textContent).toContain("Cette fiche a été modifiée ailleurs");
    expect(avis.textContent).toContain("ne sont pas enregistrées");
    const recharger = boutons("Recharger la fiche")[0];
    expect(recharger).toBeDefined();
    expect(recharger.getAttribute("type")).toBe("button");
  });

  it("etat ffige : aucun nouvel essai, la saisie est bloquee (fieldset desactive), « Valider la fiche » desactive", async () => {
    const f = await provoquerConflit();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f).toHaveBeenCalledTimes(1);
    expect(racine().querySelector("fieldset.corps").disabled).toBe(true);
    expect(boutons("Valider la fiche")[0].disabled).toBe(true);
    expect(etat()).toBe("Non enregistré : la fiche a été modifiée ailleurs");
  });

  it("la copie locale est gardee apres un conflit (rien n'a ete enregistre)", async () => {
    await provoquerConflit();
    expect(localStorage.getItem(CLE_BROUILLON)).not.toBeNull();
  });
});

describe("EditeurFiche : lecture seule", () => {
  it("cause « etat » (fiche validee ailleurs) : « Fiche validée : lecture seule », avis, saisie bloquee", async () => {
    const f = fetchSimule(echec("etat", "fiche validee", 403));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    expect(etat()).toBe("Fiche validée : lecture seule");
    expect(aUnAvis()).toBe(true);
    expect(racine().textContent).toContain("Cette fiche vient d'être validée : elle est en lecture seule.");
    expect(racine().querySelector("fieldset.corps").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("a l'ouverture (editable = false) : « Fiche validée : lecture seule », sans avis, saisie bloquee, pas de validation ni de chronometres", () => {
    monter(fiche("direct", { statut: "validee" }), { editable: false });
    expect(etat()).toBe("Fiche validée : lecture seule");
    expect(aUnAvis()).toBe(false);
    expect(racine().querySelector("fieldset.corps").disabled).toBe(true);
    expect(racine().querySelector('[data-testid="chronos"]')).toBeNull();
    expect(racine().querySelector(".validation")).toBeNull();
    expect(boutons("Valider la fiche")).toHaveLength(0);
  });

  it("a l'ouverture (editable = false) : les cles locales (copie et chronometres) sont effacees, les autres sont laissees", () => {
    localStorage.setItem(CLE_BROUILLON, "x");
    localStorage.setItem(CLE_CHRONO, chronosEnStockage());
    localStorage.setItem("autre.cle", "garde");
    monter(fiche("direct", { statut: "validee" }), { editable: false });
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
    expect(localStorage.getItem(CLE_CHRONO)).toBeNull();
    expect(localStorage.getItem("autre.cle")).toBe("garde");
  });

  it("a l'ouverture (editable = false) : aucun envoi, meme apres un long delai", async () => {
    const f = fetchSimule(succes());
    monter(fiche("differe", { statut: "validee" }), { editable: false });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("EditeurFiche : mesure inconnue", () => {
  it("un type de mesure que l'ecran ne sait pas afficher produit un avis (aussi cote client) et la classe .avis", () => {
    const ref = structuredClone(REFERENTIEL);
    ref.mesures.push({ code: "mesure-fictive-zz", type: "type-inconnu-zz", position: 9999, stockage: "mesures" });
    monter(fiche(), { referentiel: ref });
    expect(racine().textContent).toContain("Mesures que cet écran ne sait pas afficher");
    expect(racine().textContent).toContain("mesure-fictive-zz : type de mesure inconnu : type-inconnu-zz");
    expect(aUnAvis()).toBe(true);
    expect(enveloppeCollante().querySelector(".erreur[role='alert'] ul li")).not.toBeNull();
  });

  it("sans mesure inconnue : aucun avis a l'ouverture d'une fiche vierge en mode differe", () => {
    monter(fiche("differe"));
    expect(aUnAvis()).toBe(false);
    expect(cleDeStockage("edutrack.")).toEqual([]);
  });
});
