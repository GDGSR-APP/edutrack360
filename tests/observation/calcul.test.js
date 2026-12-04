/*
 * Moteur de calcul de l'observation (src/observation/calcul.ts) contre les CAS DE CONTROLE du referentiel GDGSR.
 * Les valeurs attendues sont calculees A LA MAIN (commentaires) : jamais deduites du moteur testé.
 * Referentiel : docs/referentiel/referentiel-gdgsr-v1.json (extrait du document de la direction generale). La lecture depuis la
 * BASE est verifiee dans tests/deny/observation-referentiel.test.js, avec les memes cas.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { evaluer, evaluerFiche, verifier, scoreAnnuel, arrondirRationnel, ObservationInvalide } from "../../src/observation/calcul.ts";

const REF = JSON.parse(readFileSync("docs/referentiel/referentiel-gdgsr-v1.json", "utf8"));
const CODES = REF.indicateurs.map((i) => i.code);
const tous = (n) => Object.fromEntries(CODES.map((c) => [c, n]));
const avec = (base, o) => ({ ...base, ...o });
const codes = (e) => e.map((x) => `${x.code}${x.indicateur ? ":" + x.indicateur : ""}`);

// exemple de la section 10 du referentiel
const EXEMPLE = { I1: 3, I2: 2, I3: 3, I4: 3, I5: 2, I6: 2, I7: 3, I8: 2, I9: 2, I10: 3, I11: 3, I12: 3, I13: 2 };

describe("le referentiel extrait du document correspond a la transcription du directeur de projet", () => {
  it("13 indicateurs, poids 7 8 7 9 8 6 9 8 8 8 7 7 8 = 100, domaines 15/30/25/15/15, critiques I4 I11 I13", () => {
    expect(REF.indicateurs.map((i) => i.poids)).toEqual([7, 8, 7, 9, 8, 6, 9, 8, 8, 8, 7, 7, 8]);
    expect(REF.indicateurs.reduce((s, i) => s + i.poids, 0)).toBe(100);
    expect(REF.domaines.map((d) => d.poids)).toEqual([15, 30, 25, 15, 15]);
    for (const d of REF.domaines) expect(REF.indicateurs.filter((i) => i.domaine === d.code).reduce((s, i) => s + i.poids, 0)).toBe(d.poids);
    expect(REF.indicateurs.filter((i) => i.critique).map((i) => i.code)).toEqual(["I4", "I11", "I13"]);
  });
  it("les descripteurs des 4 niveaux sont des DONNEES, lues dans le document (I4 niveau 1 : « Au moins 2 erreurs »)", () => {
    for (const i of REF.indicateurs) for (const n of ["1", "2", "3", "4"]) expect(i.descripteurs[n].length).toBeGreaterThan(10);
    expect(REF.indicateurs.find((i) => i.code === "I4").descripteurs["1"]).toMatch(/^Au moins 2 erreurs de contenu non corrigées/);
    expect(REF.indicateurs.find((i) => i.code === "I4").descripteurs["2"]).toMatch(/^Aucune erreur de contenu non corrigée/);
  });
});

describe("repères : tous au niveau 1, 2, 3, 4 = 25, 50, 75, 100 EXACTEMENT", () => {
  // Σ poids x niveau = 100 x n ; score = 100 x n / 4 = 25 n
  it.each([
    [1, 25, "D"], // 13 indicateurs au niveau 1 : condition bloquante
    [2, 50, "C"], // score 50, aucun niveau 1
    [3, 75, "B"], // 75 : bande B (70-84,9), aucun niveau 1
    [4, 100, "A"],
  ])("niveau %i partout -> %f, classe %s", (n, score, classe) => {
    const e = evaluer(REF, tous(n));
    expect(e.score).toBe(score);
    expect(e.scoreDixiemes).toBe(score * 10);
    expect(e.classe).toBe(classe);
    expect(e.provisoire).toBe(true);
  });
});

describe("exemple du referentiel : 63,5 et classe C", () => {
  // 7x3+8x2+7x3+9x3+8x2+6x2+9x3+8x2+8x2+8x3+7x3+7x3+8x2 = 254 ; 254 / 4 = 63,5
  it("score 63,5, classe C, points par indicateur du tableau de la section 10", () => {
    const e = evaluer(REF, EXEMPLE);
    expect(e.score).toBe(63.5);
    expect(e.classe).toBe("C");
    expect(e.conditionBloquante.declenchee).toBe(false);
    expect(e.detail.lignes.map((l) => l.points)).toEqual([5.25, 4, 5.25, 6.75, 4, 3, 6.75, 4, 4, 6, 5.25, 5.25, 4]);
    expect(e.detail.sommePoidsNiveaux).toBe(254);
    expect(e.detail.pointsBruts).toBe(63.5);
  });
});

describe("indicateurs non observés (NO)", () => {
  // I6 et I9 NO ; Σ poids x niveau = 254 - 6x2 - 8x2 = 226 ; Σ poids observés = 100 - 6 - 8 = 86
  // score = 226 x 100 / (4 x 86) = 65,6976... -> 65,7 ; aucun niveau 1 -> C
  it("deux NO : le score est recalculé sur les seuls indicateurs observés", () => {
    const e = evaluer(REF, avec(EXEMPLE, { I6: "NO", I9: "NO" }));
    expect(e.score).toBe(65.7);
    expect(e.classe).toBe("C");
    expect(e.nonObserves).toEqual(["I6", "I9"]);
    expect(e.detail.sommePoidsObserves).toBe(86);
    expect(e.detail.sommePoidsNiveaux).toBe(226);
    expect(e.detail.lignes.find((l) => l.code === "I6").points).toBeNull();
  });
  it("TEMOIN : traiter les NO comme des zéros donnerait 56,5 : le recalcul est bien appliqué", () => {
    // sans renormalisation : 226 / 4 = 56,5
    expect(evaluer(REF, avec(EXEMPLE, { I6: "NO", I9: "NO" })).score).not.toBe(56.5);
  });
  it("un NO n'est ni « au niveau 1 » ni « sous le niveau 3 » : tout au niveau 4 sauf un NO donne 100 et A", () => {
    const e = evaluer(REF, avec(tous(4), { I6: "NO" }));
    expect(e.score).toBe(100);
    expect(e.classe).toBe("A");
  });
  it("trois NO : refusé (trop_de_no), jamais calculé", () => {
    const pos = avec(EXEMPLE, { I1: "NO", I2: "NO", I3: "NO" });
    expect(codes(verifier(REF, pos))).toEqual(["trop_de_no"]);
    expect(() => evaluer(REF, pos)).toThrow(ObservationInvalide);
  });
  it.each(["I4", "I11", "I13"])("NO sur l'indicateur critique %s : refusé", (code) => {
    const pos = avec(EXEMPLE, { [code]: "NO" });
    expect(codes(verifier(REF, pos))).toEqual([`no_interdit_sur_critique:${code}`]);
    expect(() => evaluer(REF, pos)).toThrow(ObservationInvalide);
  });
  it("plusieurs erreurs : toutes sont rendues, pas seulement la première", () => {
    expect(codes(verifier(REF, avec(EXEMPLE, { I4: "NO", I6: "NO" })))).toEqual(["no_interdit_sur_critique:I4"]);
    expect(codes(verifier(REF, avec(EXEMPLE, { I4: "NO", I11: "NO", I6: "NO" })))).toEqual(["no_interdit_sur_critique:I4", "no_interdit_sur_critique:I11", "trop_de_no"]);
  });
});

describe("condition bloquante (étape 1) : D quel que soit le score", () => {
  // I11 = 1, les douze autres = 4 : Σ = 4 x 93 + 7 = 379 ; 379 / 4 = 94,75 -> 94,8 (moitié supérieure)
  it("un indicateur critique au niveau 1 : classe D malgré 94,8", () => {
    const e = evaluer(REF, avec(tous(4), { I11: 1 }));
    expect(e.score).toBe(94.8);
    expect(e.classeParScore).toBe("A");
    expect(e.classe).toBe("D");
    expect(e.conditionBloquante.critiquesNiveau1).toEqual(["I11"]);
  });
  it("trois indicateurs non critiques au niveau 1 : classe D (I1, I2, I3 à 1 ; reste à 4 : 4x(100-22)+22 = 334 -> 83,5)", () => {
    const e = evaluer(REF, avec(tous(4), { I1: 1, I2: 1, I3: 1 }));
    expect(e.score).toBe(83.5);
    expect(e.classe).toBe("D");
    expect(e.conditionBloquante.nombreNiveau1).toBe(3);
  });
  it("deux indicateurs non critiques au niveau 1 ne bloquent pas : (I1, I2 à 1 ; reste à 4 : 4x85+15 = 355 -> 88,75 -> 88,8) -> A rétrogradé en C", () => {
    const e = evaluer(REF, avec(tous(4), { I1: 1, I2: 1 }));
    expect(e.score).toBe(88.8);
    expect(e.conditionBloquante.declenchee).toBe(false);
    expect(e.classeParScore).toBe("A");
    expect(e.classe).toBe("C"); // A (rien sous 3) ko, B (aucun niveau 1) ko, C (au plus 2 non critiques au niveau 1) ok
  });
});

describe("cascade de la règle de décision (section 11, étape 2) : le cas à 95,5", () => {
  // I6 (poids 6) = 1, les douze autres = 4 : Σ = 4 x 94 + 6 = 382 ; 382 / 4 = 95,5
  it("score 95,5 mais classe C : A ko (I6 sous le niveau 3), B ko (I6 au niveau 1), C ok", () => {
    const e = evaluer(REF, avec(tous(4), { I6: 1 }));
    expect(e.score).toBe(95.5);
    expect(e.classeParScore).toBe("A");
    expect(e.classe).toBe("C");
    expect(e.conditionBloquante.declenchee).toBe(false);
    expect(e.cascade.map((c) => [c.classe, c.retenue])).toEqual([["A", false], ["B", false], ["C", true]]);
    expect(e.cascade[0].conditions[0].libelle).toMatch(/en dessous du niveau 3 \(I6\)/);
  });
  it("cascade jusqu'à B seulement : un indicateur au niveau 2 parmi des 4 (I1 = 2 : 4x93+14 = 386 -> 96,5) donne B", () => {
    const e = evaluer(REF, avec(tous(4), { I1: 2 }));
    expect(e.score).toBe(96.5);
    expect(e.classeParScore).toBe("A");
    expect(e.classe).toBe("B"); // A ko (I1 sous 3), B ok (aucun niveau 1)
  });
});

describe("cas de démonstration de l'arbitrage en attente : I4 au niveau 1 pour UNE erreur non corrigée", () => {
  // I4 = 1, les douze autres = 3 : Σ = 3 x 91 + 9 = 282 ; 282 / 4 = 70,5
  it("le descripteur du niveau 1 dit « au moins 2 erreurs », celui du niveau 2 « aucune » : une seule erreur n'a pas de niveau ; la règle de cumul la place au niveau 1 -> D", () => {
    const e = evaluer(REF, avec(tous(3), { I4: 1 }));
    expect(e.score).toBe(70.5);
    expect(e.classeParScore).toBe("B");
    expect(e.classe).toBe("D");
    expect(e.conditionBloquante.critiquesNiveau1).toEqual(["I4"]);
  });
});

describe("arrondi : moitié supérieure, en entiers (choix à confirmer)", () => {
  // I1 = 4, le reste de l'exemple : Σ = 254 + 7 = 261 ; 261 / 4 = 65,25 -> 65,3 (moitié paire donnerait 65,2)
  it("65,25 -> 65,3", () => {
    expect(evaluer(REF, avec(EXEMPLE, { I1: 4 })).score).toBe(65.3);
  });
  it("94,75 -> 94,8", () => {
    expect(evaluer(REF, avec(tous(4), { I11: 1 })).score).toBe(94.8);
  });
});

describe("règles de saisie", () => {
  it("indicateur manquant, inconnu, niveau invalide", () => {
    const sans = { ...EXEMPLE };
    delete sans.I5;
    expect(codes(verifier(REF, sans))).toEqual(["indicateur_manquant:I5"]);
    expect(codes(verifier(REF, avec(EXEMPLE, { I14: 2 })))).toEqual(["indicateur_inconnu:I14"]);
    for (const mauvais of [0, 5, 2.5, "no", "2"]) {
      expect(codes(verifier(REF, avec(EXEMPLE, { I2: mauvais }))), String(mauvais)).toEqual(["niveau_invalide:I2"]);
    }
  });
  it("faits observés obligatoires au niveau 1 (et seulement au niveau 1)", () => {
    const pos = avec(tous(3), { I6: 1, I9: 1 });
    expect(codes(verifier(REF, pos, {}))).toEqual(["faits_observes_requis:I6", "faits_observes_requis:I9"]);
    expect(codes(verifier(REF, pos, { I6: "  ", I9: "L'élève n'a pas reçu d'aide" }))).toEqual(["faits_observes_requis:I6"]);
    expect(verifier(REF, pos, { I6: "tâche identique pour tous", I9: "erreur ignorée" })).toEqual([]);
    expect(verifier(REF, tous(3), {})).toEqual([]); // aucun niveau 1 : aucun fait exigé
    expect(() => evaluerFiche(REF, pos, { I6: "x" })).toThrow(ObservationInvalide);
    expect(evaluerFiche(REF, pos, { I6: "x", I9: "y" }).provisoire).toBe(true);
  });
});

describe("le moteur lit le référentiel : rien n'est codé en dur (témoins)", () => {
  const clone = () => JSON.parse(JSON.stringify(REF));
  it("changer des poids (somme conservée) change le score : I6 -> 10, I1 -> 3", () => {
    const r = clone();
    r.indicateurs.find((i) => i.code === "I6").poids = 10;
    r.indicateurs.find((i) => i.code === "I1").poids = 3;
    // I6 = 1, le reste à 4 : Σ = 4 x 90 + 10 = 370 -> 92,5 (au lieu de 95,5)
    expect(evaluer(r, avec(tous(4), { I6: 1 })).score).toBe(92.5);
  });
  it("changer la criticité change l'étape 1 : I6 critique -> D", () => {
    const r = clone();
    r.indicateurs.find((i) => i.code === "I6").critique = true;
    expect(evaluer(r, avec(tous(4), { I6: 1 })).classe).toBe("D");
  });
  it("changer le plafond de NO : max_no = 1 refuse deux NO", () => {
    const r = clone();
    r.parametres.max_no = 1;
    expect(codes(verifier(r, avec(EXEMPLE, { I6: "NO", I9: "NO" })))).toEqual(["trop_de_no"]);
  });
  it("changer un seuil de classe : A à partir de 96 -> 95,5 devient B au lieu de A", () => {
    const r = clone();
    r.classes.find((c) => c.code === "A").score_min = 96;
    expect(evaluer(r, avec(tous(4), { I1: 2 })).classeParScore).toBe("A"); // 96,5
    expect(evaluer(r, avec(tous(4), { I6: 1 })).classeParScore).toBe("B"); // 95,5 < 96
  });
});

describe("score annuel : moyenne arithmétique des scores (sans conditions annuelles : non arbitré)", () => {
  it("moyenne de 63,5 et 65,7 = 64,6 ; moyenne exacte arrondie moitié supérieure", () => {
    expect(scoreAnnuel([635, 657]).score).toBe(64.6);
    expect(scoreAnnuel([635, 636]).score).toBe(63.6); // 635,5 -> 636
    expect(scoreAnnuel([500]).score).toBe(50);
    expect(() => scoreAnnuel([])).toThrow();
  });
});

describe("arithmétique exacte : l'arrondi décide d'une classe aux bornes", () => {
  // 84,95 = 1699/20 ; 69,95 = 1399/20 ; 49,95 = 999/20 : moitiés exactes, jamais 84,9499999.
  // Ces trois valeurs ne sont pas atteignables avec des poids de somme 100 (25 x S / W exigerait W multiple de 500) :
  // elles sont testées sur la fonction d'arrondi elle-même, et les bornes atteignables par le balayage ci-dessous.
  it.each([
    [1699, 20, 850, "85,0 : A"],
    [1399, 20, 700, "70,0 : B"],
    [999, 20, 500, "50,0 : C"],
    [169899, 2000, 849, "84,9495 : reste en dessous de 85"],
    [139899, 2000, 699, "69,9495"],
    [99899, 2000, 499, "49,9495"],
    [1, 8, 1, "0,125 -> 0,1 (pas une moitié)"],
    [1, 4, 3, "0,25 -> 0,3 (moitié supérieure)"],
  ])("%i/%i -> %i dixièmes (%s)", (n, d, attendu) => {
    expect(arrondirRationnel(n, d, 1)).toBe(attendu);
  });
  it("sur 20 000 positionnements pseudo-aléatoires (NO compris), le score arrondi est le plus proche du rationnel exact, moitié vers le haut (BigInt)", () => {
    let graine = 12345;
    const alea = (n) => ((graine = (graine * 1103515245 + 12345) & 0x7fffffff), graine % n);
    const poids = REF.indicateurs.map((i) => i.poids);
    const critiques = REF.indicateurs.map((i) => i.critique);
    let moitiesVues = 0;
    for (let k = 0; k < 20000; k++) {
      const pos = {};
      const non = new Set();
      const nbNo = alea(3);
      while (non.size < nbNo) {
        const j = alea(13);
        if (!critiques[j]) non.add(j);
      }
      REF.indicateurs.forEach((i, j) => (pos[i.code] = non.has(j) ? "NO" : 1 + alea(4)));
      const e = evaluer(REF, pos);
      let S = 0n, W = 0n;
      REF.indicateurs.forEach((i, j) => {
        if (!non.has(j)) {
          S += BigInt(poids[j]) * BigInt(pos[i.code]);
          W += BigInt(poids[j]);
        }
      });
      const num = 25n * S * 10n; // score x 10 = num / W
      const t = BigInt(e.scoreDixiemes);
      // la classe du seul score suit les seuils 85 / 70 / 50 appliques au score ARRONDI
      expect(e.classeParScore, JSON.stringify(pos)).toBe(e.scoreDixiemes >= 850 ? "A" : e.scoreDixiemes >= 700 ? "B" : e.scoreDixiemes >= 500 ? "C" : "D");
      // t est l'entier tel que (2t-1)/2 <= num/W < (2t+1)/2
      expect(2n * num >= (2n * t - 1n) * W && 2n * num < (2n * t + 1n) * W, JSON.stringify(pos)).toBe(true);
      if ((2n * num) % W === 0n && (num * 2n / W) % 2n === 1n) moitiesVues++;
    }
    expect(moitiesVues).toBeGreaterThan(0); // le jeu contient de vraies moitiés exactes
  });
});
