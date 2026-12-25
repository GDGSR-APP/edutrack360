// @vitest-environment jsdom
/*
 * Issue #14 : chronometres locaux + copie locale a l'ouverture (option B : le report des chronometres attend le choix de l'evaluateur).
 * Regle : un chronometre ARRETE et deja touche l'emporte sur la duree de la copie ; un chronometre qui court ou jamais touche ne reporte rien.
 * Les chronometres sont ecrits a chaque geste, en meme temps que la copie : ils ne sont jamais plus anciens qu'elle. Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, demonter, racine, etat, champEffectif, champsDuree, fetchSimule, succes, fiche, cliquer, chrono, brouillonEnStockage, chronosEnStockage, CLE_BROUILLON, CLE_CHRONO, vi } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

const copie = () => racine().querySelector('[data-testid="copie-locale"]');
const chronosArretes = () => chronosEnStockage({ seance: { acc: 5000, depuis: null, touche: true } }); // 5 s
const copieDiff = () => brouillonEnStockage({ effectif_present: 30, duree_seance_s: 120 }); // 120 s : DIFFERENT du chronometre
const dureeSeance = () => { const { min, sec } = champsDuree("Durée totale de la séance"); return [min.value, sec.value]; };

describe("ouverture sans copie : « Non enregistré » seulement si les durees locales different du serveur", () => {
  it("durees locales EGALES a celles du serveur : « Aucune modification »", () => {
    localStorage.setItem(CLE_CHRONO, chronosArretes());
    monter(fiche("direct", { duree_seance_s: 5 }));
    expect(copie()).toBeNull();
    expect(etat()).toBe("Aucune modification");
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
  });

  it("durees locales DIFFERENTES de celles du serveur : « Non enregistré » (comportement conserve : ces durees ne sont pas sur le serveur)", () => {
    localStorage.setItem(CLE_CHRONO, chronosArretes());
    monter(fiche("direct", { duree_seance_s: 60 }));
    expect(etat()).toBe("Non enregistré");
    expect(dureeSeance()).toEqual(["0", "5"]);
  });
});

describe("ouverture avec copie proposee et chronometre arrete et touche", () => {
  it("copie intacte, etat « Aucune modification », chronometre affiche, durees de la fiche encore celles du serveur jusqu'au choix", () => {
    const avant = copieDiff();
    localStorage.setItem(CLE_BROUILLON, avant);
    localStorage.setItem(CLE_CHRONO, chronosArretes());
    monter();
    expect(copie()).not.toBeNull();
    expect(localStorage.getItem(CLE_BROUILLON)).toBe(avant);
    expect(etat()).toBe("Aucune modification");
    expect(chrono("seance")).toBe("00:05");
    expect(localStorage.getItem(CLE_CHRONO)).toBe(chronosArretes());
  });

  it("Reprendre : l'effectif de la copie est conserve et la duree du CHRONOMETRE (5 s) l'emporte sur celle de la copie (120 s)", () => {
    localStorage.setItem(CLE_BROUILLON, copieDiff());
    localStorage.setItem(CLE_CHRONO, chronosArretes());
    monter();
    cliquer("Utiliser la copie de cet appareil");
    expect(champEffectif().value).toBe("30");
    expect(dureeSeance()).toEqual(["0", "5"]);
    expect(etat()).toBe("Non enregistré");
    const ecrite = JSON.parse(localStorage.getItem(CLE_BROUILLON)).patch;
    expect(ecrite.effectif_present).toBe(30);
    expect(ecrite.duree_seance_s).toBe(5);
  });

  it("Reprendre puis rechargement : ni la saisie ni la duree ne disparaissent", () => {
    localStorage.setItem(CLE_BROUILLON, copieDiff());
    localStorage.setItem(CLE_CHRONO, chronosArretes());
    monter();
    cliquer("Utiliser la copie de cet appareil");
    demonter();
    monter();
    expect(copie()).not.toBeNull();
    cliquer("Utiliser la copie de cet appareil");
    expect(champEffectif().value).toBe("30");
    expect(dureeSeance()).toEqual(["0", "5"]);
    expect(chrono("seance")).toBe("00:05");
  });

  it("Abandonner : la copie est ecartee, la duree du chronometre est reportee", () => {
    localStorage.setItem(CLE_BROUILLON, copieDiff());
    localStorage.setItem(CLE_CHRONO, chronosArretes());
    monter();
    cliquer("Garder la version du serveur");
    expect(copie()).toBeNull();
    expect(champEffectif().value).toBe(""); // la saisie abandonnee volontairement
    expect(dureeSeance()).toEqual(["0", "5"]);
    expect(etat()).toBe("Non enregistré");
  });

  it("Abandonner puis rechargement : la duree du chronometre ne disparait pas (stockage chrono intact, copie proposee a nouveau)", () => {
    localStorage.setItem(CLE_BROUILLON, copieDiff());
    localStorage.setItem(CLE_CHRONO, chronosArretes());
    monter();
    cliquer("Garder la version du serveur");
    demonter();
    monter();
    expect(localStorage.getItem(CLE_CHRONO)).toBe(chronosArretes());
    expect(copie()).not.toBeNull(); // la copie ecrite apres le report porte la duree
    cliquer("Utiliser la copie de cet appareil");
    expect(dureeSeance()).toEqual(["0", "5"]);
    expect(chrono("seance")).toBe("00:05");
  });

  it("chronometre qui court ou jamais touche : rien n'est reporte, la copie garde sa duree", () => {
    localStorage.setItem(CLE_BROUILLON, copieDiff());
    localStorage.setItem(CLE_CHRONO, chronosEnStockage()); // aucun chronometre touche
    monter();
    cliquer("Utiliser la copie de cet appareil");
    expect(dureeSeance()).toEqual(["2", "0"]); // 120 s de la copie
  });
});

describe("fermeture avec la banniere affichee : rien n'est envoye, rien n'est perdu", () => {
  it("pagehide : aucun envoi, copie et chronometres intacts", () => {
    const avant = copieDiff();
    localStorage.setItem(CLE_BROUILLON, avant);
    localStorage.setItem(CLE_CHRONO, chronosArretes());
    const f = fetchSimule(succes());
    monter();
    window.dispatchEvent(new Event("pagehide"));
    expect(f).not.toHaveBeenCalled();
    expect(localStorage.getItem(CLE_BROUILLON)).toBe(avant);
    expect(localStorage.getItem(CLE_CHRONO)).toBe(chronosArretes());
  });

  it("fermeture de page (beforeNavigate) : non annulee (rien a enregistrer), copie intacte ; apres la fermeture, la copie est reproposee avec ses valeurs", () => {
    const avant = copieDiff();
    localStorage.setItem(CLE_BROUILLON, avant);
    localStorage.setItem(CLE_CHRONO, chronosArretes());
    monter();
    const nav = { cancel: vi.fn(), willUnload: true, to: null };
    globalThis.__avantNavigation(nav);
    expect(nav.cancel).not.toHaveBeenCalled();
    expect(localStorage.getItem(CLE_BROUILLON)).toBe(avant);
    demonter();
    monter();
    cliquer("Utiliser la copie de cet appareil");
    expect(champEffectif().value).toBe("30");
    expect(dureeSeance()).toEqual(["0", "5"]);
  });
});
