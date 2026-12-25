// @vitest-environment jsdom
/*
 * Lot 3 (issue #15), commentaire du 24/12 : la banniere de copie locale et le chronometre de seance portaient deux boutons « Reprendre » pour deux
 * actions sans rapport (le directeur de projet les a confondus). Libelles choisis par le directeur de projet :
 *   banniere : « Utiliser la copie de cet appareil » / « Garder la version du serveur » ; chronometre : « Reprendre la séance ».
 * Ce test les verifie AFFICHES ENSEMBLE, et verifie qu'aucun mot d'action n'est commun aux deux. Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, racine, fiche, brouillonEnStockage, chronosEnStockage, CLE_BROUILLON, CLE_CHRONO } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

const textes = (el) => [...el.querySelectorAll("button")].map((b) => b.textContent.trim());

describe("EditeurFiche : libelles distincts (banniere de copie locale / chronometre)", () => {
  function banniereEtChronometreEnsemble() {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }));
    localStorage.setItem(CLE_CHRONO, chronosEnStockage({ seance: { acc: 5000, depuis: null, touche: true } })); // seance en pause : bouton de reprise
    monter(fiche("direct"));
  }

  it("banniere : « Utiliser la copie de cet appareil » et « Garder la version du serveur »", () => {
    banniereEtChronometreEnsemble();
    expect(textes(racine().querySelector('[data-etat="copie-locale"]'))).toEqual(["Utiliser la copie de cet appareil", "Garder la version du serveur"]);
  });

  it("chronometre en pause : « Reprendre la séance »", () => {
    banniereEtChronometreEnsemble();
    expect(textes(racine().querySelector('[data-testid="chronos"]'))).toContain("Reprendre la séance");
  });

  it("affiches ensemble : les trois libelles sont differents, la banniere ne contient plus le mot « Reprendre », un seul bouton de la page le contient", () => {
    banniereEtChronometreEnsemble();
    const banniere = textes(racine().querySelector('[data-etat="copie-locale"]'));
    const seance = "Reprendre la séance";
    const concernes = [...banniere, seance];
    expect(new Set(concernes).size).toBe(concernes.length);
    for (const t of banniere) expect(t).not.toMatch(/reprendre/i);
    expect(textes(racine()).filter((t) => /reprendre/i.test(t))).toEqual([seance]);
  });
});
