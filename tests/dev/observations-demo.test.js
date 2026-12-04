/*
 * Observations de demonstration du generateur (src/dev/observations-demo.ts) rejouees dans le moteur (src/observation/calcul.ts) :
 * les valeurs attendues ECRITES A LA MAIN dans les cas doivent etre celles du moteur, et les saisies a refuser doivent l'etre
 * avec les codes attendus. Consigne du directeur de projet : cas de controle 25/50/75/100, 63,5, deux NO, trois NO refuse,
 * NO sur I4/I11/I13 refuse, critique au niveau 1, 95,5, I4 pour une seule erreur.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { OBSERVATIONS_DEMO } from "../../src/dev/observations-demo.ts";
import { evaluerFiche, verifier, ObservationInvalide } from "../../src/observation/calcul.ts";

const REF = JSON.parse(readFileSync("docs/referentiel/referentiel-gdgsr-v1.json", "utf8"));
const codes = (e) => e.map((x) => (x.indicateur ? `${x.code}:${x.indicateur}` : x.code));

describe("observations de demonstration", () => {
  it("ids uniques, au moins un cas accepte et un refuse par categorie du directeur", () => {
    const ids = OBSERVATIONS_DEMO.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ["tous-niveau-1", "tous-niveau-4", "exemple-referentiel", "deux-no", "trois-no-refuse", "no-i4-refuse", "no-i11-refuse", "no-i13-refuse", "critique-niveau-1", "cas-95-5", "i4-une-seule-erreur"]) {
      expect(ids, id).toContain(id);
    }
  });
  for (const c of OBSERVATIONS_DEMO) {
    it(`${c.id} : ${c.refus ? "refusé " + c.refus.join(", ") : "score " + c.attendu.score + " classe " + c.attendu.classe}`, () => {
      if (c.refus) {
        expect(codes(verifier(REF, c.positionnement, c.faits))).toEqual(c.refus);
        expect(() => evaluerFiche(REF, c.positionnement, c.faits)).toThrow(ObservationInvalide);
      } else {
        const e = evaluerFiche(REF, c.positionnement, c.faits);
        expect({ score: e.score, classe: e.classe, classeParScore: e.classeParScore, bloquante: e.conditionBloquante.declenchee }).toEqual(c.attendu);
        expect(e.provisoire).toBe(true);
      }
    });
  }
});
