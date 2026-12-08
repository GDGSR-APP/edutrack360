/*
 * Chronometres du mode direct (src/observation/chrono.ts) : delta d'horloge, exclusion mutuelle temps actif / temps mort, absent
 * n'est pas 0, rappels d'engagement a 10 / 50 / 90 % de la duree prevue. Aucun test voisin. Consigne du directeur de projet :
 * « Tu peux lancer l'etape 4 » (lot 2, mode direct).
 */
import { describe, it, expect } from "vitest";
import {
  chronosVides, basculerSeance, basculerPartie, toutArreter, fixer, ecoule, secondes, enMarche, rappelDu, prochainReleveVide, chronosDepuisJson, RAPPELS,
} from "../../src/observation/chrono.ts";

const T0 = 1_800_000_000_000;
const s = (n) => n * 1000;
const demarree = () => basculerSeance(chronosVides(), T0);

describe("delta d'horloge", () => {
  it("un chronometre jamais demarre : non renseigne (null), pas 0", () => {
    expect(secondes(chronosVides().seance, T0)).toBeNull();
  });
  it("le temps ecoule se calcule par difference d'horloge, sans compter de ticks", () => {
    expect(ecoule(demarree().seance, T0 + s(125.4))).toBe(125400);
    expect(secondes(demarree().seance, T0 + s(125.4))).toBe(125);
  });
  it("une pause fige le temps ; la reprise repart de la valeur figee", () => {
    const pause = basculerSeance(demarree(), T0 + s(60));
    expect(enMarche(pause.seance)).toBe(false);
    expect(ecoule(pause.seance, T0 + s(9999))).toBe(s(60));
    const reprise = basculerSeance(pause, T0 + s(100));
    expect(ecoule(reprise.seance, T0 + s(130))).toBe(s(90));
  });
  it("une horloge reculee ne donne jamais un temps negatif", () => {
    expect(ecoule(demarree().seance, T0 - s(500))).toBe(0);
  });
  it("une seance mise en pause a 0 s vaut 0 (touche), pas null", () => {
    expect(secondes(basculerSeance(demarree(), T0).seance, T0)).toBe(0);
  });
});

describe("temps actif et temps mort : mutuellement exclusifs", () => {
  it("impossible de demarrer le temps actif tant que la seance ne court pas", () => {
    expect(basculerPartie(chronosVides(), "actif", T0)).toEqual(chronosVides());
  });
  it("demarrer le temps actif puis le temps mort arrete le temps actif au meme instant", () => {
    let c = basculerPartie(demarree(), "actif", T0 + s(10));
    c = basculerPartie(c, "mort", T0 + s(70));
    expect(enMarche(c.actif)).toBe(false);
    expect(enMarche(c.mort)).toBe(true);
    expect(ecoule(c.actif, T0 + s(500))).toBe(s(60));
  });
  it("demarrer le temps mort puis le temps actif arrete le temps mort", () => {
    let c = basculerPartie(demarree(), "mort", T0 + s(5));
    c = basculerPartie(c, "actif", T0 + s(20));
    expect(enMarche(c.mort)).toBe(false);
    expect(enMarche(c.actif)).toBe(true);
    expect(ecoule(c.mort, T0 + s(500))).toBe(s(15));
  });
  it("jamais les deux en marche, quelle que soit la suite de gestes (parcours exhaustif sur 6 gestes)", () => {
    const gestes = [(c, t) => basculerSeance(c, t), (c, t) => basculerPartie(c, "actif", t), (c, t) => basculerPartie(c, "mort", t)];
    const fautes = [];
    const parcourir = (c, profondeur, trace) => {
      if (enMarche(c.actif) && enMarche(c.mort)) fautes.push(trace.join(","));
      if (profondeur === 0) return;
      gestes.forEach((g, i) => parcourir(g(c, T0 + s(10 * (6 - profondeur + 1))), profondeur - 1, [...trace, i]));
    };
    parcourir(chronosVides(), 6, []);
    expect(fautes).toEqual([]);
  });
  it("la pause de la seance arrete aussi temps actif et temps mort", () => {
    const c = basculerSeance(basculerPartie(demarree(), "actif", T0 + s(10)), T0 + s(40));
    expect(enMarche(c.actif)).toBe(false);
    expect(ecoule(c.actif, T0 + s(999))).toBe(s(30));
  });
  it("la reprise de la seance ne relance pas toute seule le temps actif", () => {
    const c = basculerSeance(basculerSeance(basculerPartie(demarree(), "actif", T0 + s(10)), T0 + s(40)), T0 + s(50));
    expect(enMarche(c.seance)).toBe(true);
    expect(enMarche(c.actif)).toBe(false);
  });
  it("arreter le temps actif ne touche pas au temps mort ni a la seance", () => {
    const c = basculerPartie(basculerPartie(demarree(), "actif", T0 + s(10)), "actif", T0 + s(20));
    expect(enMarche(c.seance)).toBe(true);
    expect(c.mort.touche).toBe(false);
  });
  it("tout arreter fige les trois chronometres", () => {
    const c = toutArreter(basculerPartie(demarree(), "mort", T0 + s(10)), T0 + s(30));
    expect([c.seance, c.actif, c.mort].some(enMarche)).toBe(false);
    expect(ecoule(c.seance, T0 + s(999))).toBe(s(30));
    expect(ecoule(c.mort, T0 + s(999))).toBe(s(20));
  });
});

describe("« aucun temps mort » est une reponse, pas un oubli", () => {
  it("fixer a 0 un chronometre non demarre le rend renseigne : 0 s", () => {
    expect(secondes(fixer(chronosVides(), "mort", 0).mort, T0)).toBe(0);
  });
  it("fixer a une duree (correction manuelle)", () => expect(secondes(fixer(chronosVides(), "actif", 125).actif, T0)).toBe(125));
  it("fixer a null remet le chronometre a non renseigne", () => expect(secondes(fixer(fixer(chronosVides(), "actif", 30), "actif", null).actif, T0)).toBeNull());
  it("fixer un chronometre qui court est refuse", () => {
    const c = basculerPartie(demarree(), "actif", T0 + s(1));
    expect(fixer(c, "actif", 999)).toEqual(c);
  });
});

describe("rappels d'engagement a 10 %, 50 % et 90 % de la duree prevue", () => {
  const PREVUE = 3000; // 50 minutes
  const apres = (secs, engages = [null, null, null]) => rappelDu(demarree(), PREVUE, engages, T0 + s(secs));
  it("les seuils sont 10 %, 50 % et 90 % (et non 25/50/75 comme le v0)", () => expect([...RAPPELS]).toEqual([0.1, 0.5, 0.9]));
  it("avant 10 % : aucun rappel", () => expect(apres(299)).toBeNull());
  it("a 10 % : releve 1 (debut)", () => expect(apres(300)).toBe(0));
  it("a 50 % : releve 1 s'il n'est pas fait, sinon releve 2", () => {
    expect(apres(1500)).toBe(0);
    expect(apres(1500, [20, null, null])).toBe(1);
  });
  it("a 90 % : le releve 3 une fois les deux premiers faits", () => expect(apres(2700, [20, 25, null])).toBe(2));
  it("tout est fait : plus de rappel", () => expect(apres(3000, [20, 25, 27])).toBeNull());
  it("un releve saisi a 0 est un releve fait (0 n'est pas absent)", () => expect(apres(300, [0, null, null])).toBeNull());
  it("pas de rappel si la seance est en pause", () => {
    expect(rappelDu(basculerSeance(demarree(), T0 + s(400)), PREVUE, [null, null, null], T0 + s(2000))).toBeNull();
  });
  it.each([[null], [0], [-5]])("duree prevue %j : pas de rappel automatique (declenchement manuel)", (d) => {
    expect(rappelDu(demarree(), d, [null, null, null], T0 + s(9999))).toBeNull();
  });
  it("declenchement manuel : premier releve encore vide", () => {
    expect(prochainReleveVide([null, null, null])).toBe(0);
    expect(prochainReleveVide([20, null, null])).toBe(1);
    expect(prochainReleveVide([20, 0, null])).toBe(2);
    expect(prochainReleveVide([20, 25, 27])).toBeNull();
  });
});

describe("sauvegarde locale des chronometres (un rechargement en pleine seance ne perd rien)", () => {
  it("un chronometre en marche, serialise puis relu, continue de compter depuis le meme instant de depart", () => {
    const c = basculerPartie(demarree(), "actif", T0 + s(10));
    const relu = chronosDepuisJson(JSON.stringify(c));
    expect(relu).toEqual(c);
    expect(ecoule(relu.actif, T0 + s(100))).toBe(s(90));
    expect(ecoule(relu.seance, T0 + s(100))).toBe(s(100));
  });
  it.each([[null], [""], ["pas du json"], ['{"seance":1}'], ['{"seance":{"acc":-1,"depuis":null,"touche":true},"actif":{"acc":0,"depuis":null,"touche":false},"mort":{"acc":0,"depuis":null,"touche":false}}'],
    ['{"seance":{"acc":"x","depuis":null,"touche":true},"actif":{},"mort":{}}']])("contenu inattendu %j : null, jamais une exception", (brut) => {
    expect(chronosDepuisJson(brut)).toBeNull();
  });
});
