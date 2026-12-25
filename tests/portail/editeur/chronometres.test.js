// @vitest-environment jsdom
/*
 * Caracterisation de EditeurFiche (issue #13) : chronometres du mode direct et rappels de releve d'engagement.
 * Cle edutrack.chrono.<utilisateur>.<fiche>. Fige le comportement ACTUEL, sans rien corriger. Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, racine, aUnAvis, boutons, cliquer, chrono, champsDuree, dureeDeMesure, fiche, chronosEnStockage, CLE_CHRONO, vi, flushSync } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

const demarrerSeance = () => cliquer("Démarrer la séance");
const stockage = () => JSON.parse(localStorage.getItem(CLE_CHRONO));
const rappel = () => racine().querySelector('[data-testid="rappel"]');
const avancer = async (ms) => { await vi.advanceTimersByTimeAsync(ms); flushSync(); };

describe("EditeurFiche : chronometres", () => {
  it("mode direct : trois chronometres a 00:00, seuls « Démarrer la séance » est actif, pas de cle locale ecrite", () => {
    monter();
    expect(chrono("seance")).toBe("00:00");
    expect(chrono("actif")).toBe("00:00");
    expect(chrono("mort")).toBe("00:00");
    const [actif, mort] = boutons("Démarrer");
    expect(actif.disabled).toBe(true);
    expect(mort.disabled).toBe(true);
    expect(boutons("Démarrer la séance")[0].disabled).toBe(false);
    expect(localStorage.getItem(CLE_CHRONO)).toBeNull();
  });

  it("mode differe : aucun chronometre", () => {
    monter(fiche("differe"));
    expect(racine().querySelector('[data-testid="chronos"]')).toBeNull();
  });

  it("demarrage : l'affichage suit l'horloge (00:05 apres 5 s) et la cle locale est ecrite", async () => {
    monter();
    demarrerSeance();
    await avancer(5000);
    expect(chrono("seance")).toBe("00:05");
    expect(boutons("Mettre en pause")).toHaveLength(1);
    const s = stockage();
    expect(s.seance.touche).toBe(true);
    expect(typeof s.seance.depuis).toBe("number");
    expect(s.actif).toEqual({ acc: 0, depuis: null, touche: false });
  });

  it("pause : le chronometre s'arrete, le bouton devient « Reprendre la séance », la duree est reportee dans la fiche (min / s)", async () => {
    monter();
    demarrerSeance();
    await avancer(65_000);
    cliquer("Mettre en pause");
    expect(boutons("Reprendre la séance")).toHaveLength(1);
    await avancer(10_000);
    expect(chrono("seance")).toBe("01:05");
    const d = champsDuree("Durée totale de la séance");
    expect([d.min.value, d.sec.value]).toEqual(["1", "5"]);
    expect(stockage().seance).toMatchObject({ acc: 65_000, depuis: null, touche: true });
  });

  it("reprise : le temps repart de la valeur accumulee", async () => {
    monter();
    demarrerSeance();
    await avancer(5000);
    cliquer("Mettre en pause");
    await avancer(20_000);
    cliquer("Reprendre la séance");
    await avancer(3000);
    expect(chrono("seance")).toBe("00:08");
  });

  it("temps actif et temps mort sont mutuellement exclusifs ; demarrer l'un arrete l'autre au meme instant", async () => {
    monter();
    demarrerSeance();
    cliquer("Démarrer", { n: 0 }); // actif
    await avancer(3000);
    cliquer("Démarrer", { n: 0 }); // le premier « Démarrer » restant est celui du temps mort : il arrete l'actif
    await avancer(2000);
    expect(chrono("actif")).toBe("00:03");
    expect(chrono("mort")).toBe("00:02");
    const s = stockage();
    expect(s.actif.depuis).toBeNull();
    expect(typeof s.mort.depuis).toBe("number");
  });

  it("l'arret d'un chronometre reporte sa duree dans la mesure correspondante ; un chronometre qui court ne s'ecrit pas", async () => {
    monter();
    demarrerSeance();
    cliquer("Démarrer", { n: 0 });
    await avancer(7000);
    const actif = dureeDeMesure("temps_actif");
    expect([actif.min.value, actif.sec.value]).toEqual(["", ""]); // en marche : rien n'est reporte
    cliquer("Arrêter");
    expect([dureeDeMesure("temps_actif").min.value, dureeDeMesure("temps_actif").sec.value]).toEqual(["0", "7"]);
    expect([dureeDeMesure("temps_mort").min.value, dureeDeMesure("temps_mort").sec.value]).toEqual(["", ""]); // jamais demarre : reste non renseigne
  });

  it("la pause de la seance arrete aussi temps actif et temps mort et reporte les trois durees", async () => {
    monter();
    demarrerSeance();
    cliquer("Démarrer", { n: 0 });
    await avancer(4000);
    cliquer("Mettre en pause");
    expect(boutons("Démarrer").every((b) => b.disabled)).toBe(true);
    expect(chrono("actif")).toBe("00:04");
    const s = stockage();
    expect(s.seance.depuis).toBeNull();
    expect(s.actif.depuis).toBeNull();
    expect([dureeDeMesure("temps_actif").min.value, dureeDeMesure("temps_actif").sec.value]).toEqual(["0", "4"]);
  });

  it("« Aucun temps mort (0) » : reponse explicite 0 reportee dans la mesure", () => {
    monter();
    cliquer("Aucun temps mort (0)");
    expect([dureeDeMesure("temps_mort").min.value, dureeDeMesure("temps_mort").sec.value]).toEqual(["0", "0"]);
  });

  it("a l'ouverture, des chronometres locaux sont relus et leurs durees reportees dans la fiche", () => {
    localStorage.setItem(CLE_CHRONO, chronosEnStockage({ seance: { acc: 90_000, depuis: null, touche: true } }));
    monter();
    expect(chrono("seance")).toBe("01:30");
    const d = champsDuree("Durée totale de la séance");
    expect([d.min.value, d.sec.value]).toEqual(["1", "30"]);
  });

  it("chronometre local illisible : ignore, chronometres a 00:00", () => {
    localStorage.setItem(CLE_CHRONO, "{pas du json");
    monter();
    expect(chrono("seance")).toBe("00:00");
  });

  it("un chronometre en marche au rechargement continue a partir de l'instant stocke (calcul par delta d'horloge)", async () => {
    localStorage.setItem(CLE_CHRONO, chronosEnStockage({ seance: { acc: 0, depuis: Date.now() - 30_000, touche: true } }));
    monter();
    await avancer(1000);
    expect(chrono("seance")).toBe("00:31");
  });
});

describe("EditeurFiche : rappel de releve d'engagement", () => {
  const duree100 = () => monter(fiche("direct", { duree_prevue_s: 100 }));
  const saisirReleve = (i, valeur) => {
    const champ = racine().querySelectorAll('[data-testid="mesure-engagement"] input')[i];
    champ.value = valeur;
    champ.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
  };

  it("rien sans duree prevue, meme seance demarree", async () => {
    monter();
    demarrerSeance();
    await avancer(600_000);
    expect(rappel()).toBeNull();
  });

  it("10 %, 50 % et 90 % de la duree prevue : le rappel apparait, nomme le releve et passe l'enveloppe en .avis", async () => {
    duree100();
    demarrerSeance();
    await avancer(9000);
    expect(rappel()).toBeNull();
    expect(aUnAvis()).toBe(false);
    await avancer(1000); // 10 s
    expect(rappel().textContent).toContain("Relevé d'engagement 1 (début de séance) à saisir.");
    expect(rappel().getAttribute("role")).toBe("alert");
    expect(aUnAvis()).toBe(true);
    saisirReleve(0, "12");
    expect(rappel()).toBeNull();
    await avancer(40_000); // 50 s
    expect(rappel().textContent).toContain("Relevé d'engagement 2 (milieu de séance) à saisir.");
    saisirReleve(1, "11");
    await avancer(40_000); // 90 s
    expect(rappel().textContent).toContain("Relevé d'engagement 3 (fin de séance) à saisir.");
  });

  it("« Plus tard » masque le rappel", async () => {
    duree100();
    demarrerSeance();
    await avancer(10_000);
    cliquer("Plus tard");
    expect(rappel()).toBeNull();
    expect(aUnAvis()).toBe(false);
  });

  it("un releve deja saisi supprime son rappel", async () => {
    duree100();
    demarrerSeance();
    await avancer(10_000);
    expect(rappel()).not.toBeNull();
    saisirReleve(0, "12");
    expect(rappel()).toBeNull();
  });

  it("« Saisir maintenant » donne le focus au premier releve vide ; « Déclencher un relevé d'engagement » aussi (sans duree prevue)", async () => {
    duree100();
    document.body.appendChild(racine());
    demarrerSeance();
    await avancer(10_000);
    cliquer("Saisir maintenant");
    const champs = racine().querySelectorAll('[data-testid="mesure-engagement"] input');
    expect(document.activeElement).toBe(champs[0]);
    champs[0].blur();
    cliquer("Déclencher un relevé d'engagement");
    expect(document.activeElement).toBe(champs[0]);
  });
});
