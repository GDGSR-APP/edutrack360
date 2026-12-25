// @vitest-environment jsdom
/*
 * Caracterisation de EditeurFiche (issue #13) : copie locale (filet de securite en localStorage).
 * Cle edutrack.brouillon.<utilisateur>.<fiche>. Fige le comportement ACTUEL, sans rien corriger. Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, racine, etat, aUnAvis, champEffectif, saisirEffectif, fetchSimule, succes, fiche, boutons, cliquer, brouillonEnStockage, CLE_BROUILLON, UTILISATEUR, FICHE_ID, vi } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

const copie = () => racine().querySelector('[data-testid="copie-locale"]');

describe("EditeurFiche : copie locale proposee a l'ouverture", () => {
  it("la cle suit le schema edutrack.brouillon.<utilisateur>.<fiche>", async () => {
    fetchSimule(succes());
    monter();
    saisirEffectif("25");
    expect(Object.keys(localStorage)).toEqual([`edutrack.brouillon.${UTILISATEUR}.${FICHE_ID}`]);
  });

  it("copie du jour, differente du serveur : avis « copie-locale » avec Reprendre / Abandonner, enveloppe en classe .avis", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }));
    monter();
    expect(copie()).not.toBeNull();
    expect(copie().getAttribute("role")).toBe("alert");
    expect(aUnAvis()).toBe(true);
    expect(copie().textContent).toContain("Des modifications de cet appareil n'ont pas été enregistrées");
    expect(boutons("Utiliser la copie de cet appareil")).toHaveLength(1);
    expect(boutons("Garder la version du serveur")).toHaveLength(1);
    // proposee, jamais appliquee en silence
    expect(champEffectif().value).toBe("");
  });

  it("la date de la copie est donnee en heure du Maroc", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }, 1, "2026-12-16T09:05:00+01:00"));
    monter();
    expect(copie().textContent).toMatch(/\(copie de \d{1,2} h 05\)/);
  });

  it("Reprendre : la copie est appliquee a la fiche, l'avis disparait, la modification est enregistree normalement", async () => {
    const f = fetchSimule(succes());
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }));
    monter();
    cliquer("Utiliser la copie de cet appareil");
    expect(copie()).toBeNull();
    expect(champEffectif().value).toBe("30");
    expect(etat()).toBe("Non enregistré");
    await vi.advanceTimersByTimeAsync(1200);
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.parse(f.mock.calls[0][1].body.get("patch")).effectif_present).toBe(30);
    expect(etat()).toMatch(/^Enregistré à /);
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
  });

  it("Abandonner : l'avis disparait, la cle est effacee, la fiche reste celle du serveur, rien n'est envoye", async () => {
    const f = fetchSimule(succes());
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }));
    monter();
    cliquer("Garder la version du serveur");
    expect(copie()).toBeNull();
    expect(aUnAvis()).toBe(false);
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
    expect(champEffectif().value).toBe("");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f).not.toHaveBeenCalled();
    expect(etat()).toBe("Aucune modification");
  });

  it("fiche modifiee ailleurs depuis la copie (revision plus recente) : l'avis previent que reprendre REMPLACERA ces changements", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }, 1));
    monter(fiche("differe", { revision: 4 }));
    expect(copie().textContent).toContain("La fiche a été modifiée ailleurs depuis cette copie : la reprendre remplacera ces changements.");
  });

  it("meme revision : pas de mise en garde supplementaire", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }, 1));
    monter(fiche("differe"));
    expect(copie().textContent).not.toContain("remplacera");
  });
});

describe("EditeurFiche : copie locale ecartee sans rien proposer", () => {
  it("copie illisible (JSON invalide) : rien n'est propose, la cle est effacee", () => {
    localStorage.setItem(CLE_BROUILLON, "{pas du json");
    monter(fiche("differe"));
    expect(copie()).toBeNull();
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
  });

  it("copie de forme inattendue (cle inconnue dans le patch) : rien n'est propose, la cle est effacee", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ champ_inconnu: 1 }));
    monter(fiche("differe"));
    expect(copie()).toBeNull();
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
  });

  it("copie perimee (d'un autre jour, heure du Maroc) : rien n'est propose, la cle est effacee", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }, 1, "2026-12-15T09:30:00+01:00"));
    monter(fiche("differe"));
    expect(copie()).toBeNull();
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
  });

  it("copie datee du futur (horloge deregleee, plus de 5 min) : traitee comme perimee", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }, 1, "2026-12-16T11:00:00+01:00"));
    monter(fiche("differe"));
    expect(copie()).toBeNull();
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
  });

  it("copie qui n'apporte rien (identique a la fiche du serveur) : rien n'est propose, la cle est effacee", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({ effectif_present: 30 }));
    monter(fiche("differe", { effectif_present: 30 }));
    expect(copie()).toBeNull();
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
  });

  it("copie d'un autre utilisateur ou d'une autre fiche : ignoree, jamais touchee", () => {
    const autre = `edutrack.brouillon.${UTILISATEUR}.22222222-2222-4222-8222-222222222222`;
    localStorage.setItem(autre, brouillonEnStockage({ effectif_present: 30 }));
    monter(fiche("differe"));
    expect(copie()).toBeNull();
    expect(localStorage.getItem(autre)).not.toBeNull();
  });
});
