/*
 * Coherences des mesures (src/observation/mesures.ts), communes aux deux modes de saisie (direct / differe) et a la soumission.
 * Consigne du directeur de projet : temps actif + temps mort <= duree ; engages <= effectif present sur chacun des trois releves ;
 * reussites a la tache de sortie <= effectif present ; controles dans les DEUX modes ; pas d'estimation « a l'impression ».
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { verifierMesures, mesuresVides, tauxEngagement } from "../../src/observation/mesures.ts";

const REF = JSON.parse(readFileSync("docs/referentiel/referentiel-gdgsr-v1.json", "utf8"));
const codes = (e) => e.map((x) => x.code + (x.mesure ? ":" + x.mesure : ""));
const fiche = (o = {}) => ({ ...mesuresVides(), effectif_present: 30, duree_seance_s: 3000, temps_actif_s: 2000, temps_mort_s: 600, engages: [20, 25, 27], reussites_sortie: 22, ...o });
const complete = (o = {}) => {
  const f = fiche(o);
  f.mesures = {
    etapes_cles: ["E1", "E2", "E3"], reformulation: { interroges: 4, capables: 3 }, erreurs_contenu: 0, modalites_travail: ["groupe", "collectif"],
    differenciation: 1, verifications: 3, retroactions: 6, ajustements: 2, questions_haut_niveau: 4, questions_total: 12, participation: 18,
    interruptions_discipline: 1,
    objectif_annonce: true, autoevaluation_pairs: false, seance_terminee: true, reprises_consigne: 1, supports_differents: 2, reponses_recueillies: 20, initiatives_spontanees: false, ...(o.mesures ?? {}),
  };
  return f;
};

describe("coherences communes aux deux modes", () => {
  it("une fiche coherente : aucune erreur, soumission comprise", () => {
    expect(verifierMesures(REF, complete(), { soumission: true })).toEqual([]);
  });
  it("temps actif + temps mort > duree de la seance (chacun seul inferieur) : refuse", () => {
    expect(codes(verifierMesures(REF, fiche({ temps_actif_s: 2000, temps_mort_s: 1001 })))).toEqual(["duree_depassee"]);
    expect(verifierMesures(REF, fiche({ temps_actif_s: 2000, temps_mort_s: 1000 }))).toEqual([]); // egalite permise (<=)
  });
  it("chacun des trois releves d'engagement <= effectif present", () => {
    for (const i of [0, 1, 2]) {
      const engages = [10, 10, 10];
      engages[i] = 31;
      expect(codes(verifierMesures(REF, fiche({ engages })))).toEqual([`engagement_depasse:engagement ${i + 1}`]);
    }
    expect(verifierMesures(REF, fiche({ engages: [30, 30, 30] }))).toEqual([]);
  });
  it("reussites a la tache de sortie <= effectif present", () => {
    expect(codes(verifierMesures(REF, fiche({ reussites_sortie: 31 })))).toEqual(["reussites_depassees:tache_sortie"]);
    expect(verifierMesures(REF, fiche({ reussites_sortie: 30 }))).toEqual([]);
  });
  it("le controle suit l'effectif MODIFIE apres coup : on baisse l'effectif, les releves deja saisis deviennent incoherents", () => {
    const f = fiche({ engages: [20, 25, 27] });
    expect(verifierMesures(REF, f)).toEqual([]);
    f.effectif_present = 24;
    expect(codes(verifierMesures(REF, f))).toEqual(["engagement_depasse:engagement 2", "engagement_depasse:engagement 3"]);
  });
  it("valeurs negatives, decimales ou textuelles : refusees (aucune estimation, aucun arrondi silencieux)", () => {
    for (const v of [-1, 2.5, "12", NaN]) expect(codes(verifierMesures(REF, fiche({ temps_actif_s: v }))), String(v)).toContain("valeur_invalide:temps_actif_s");
  });
});

describe("mesures definies par le referentiel", () => {
  it("reformulation : 3 a 5 interroges, pas plus de capables que d'interroges", () => {
    for (const r of [{ interroges: 2, capables: 1 }, { interroges: 6, capables: 2 }, { interroges: 4, capables: 5 }]) {
      expect(codes(verifierMesures(REF, complete({ mesures: { reformulation: r } })))).toEqual(["reformulation_incoherente:reformulation"]);
    }
    expect(verifierMesures(REF, complete({ mesures: { reformulation: { interroges: 5, capables: 5 } } }))).toEqual([]);
  });
  it("participation <= effectif ; questions de haut niveau <= questions posees", () => {
    expect(codes(verifierMesures(REF, complete({ mesures: { participation: 31 } })))).toEqual(["participation_depassee:participation"]);
    expect(codes(verifierMesures(REF, complete({ mesures: { questions_haut_niveau: 13, questions_total: 12 } })))).toEqual(["questions_incoherentes:questions_haut_niveau"]);
    // les cinq mesures requalifiees (04/12/2026) : un comptage n'est pas une estimation
    expect(codes(verifierMesures(REF, complete({ mesures: { reponses_recueillies: 31 } })))).toEqual(["participation_depassee:reponses_recueillies"]); // > effectif present (30)
    expect(codes(verifierMesures(REF, complete({ mesures: { seance_terminee: "oui" } })))).toEqual(["valeur_invalide:seance_terminee"]); // une case est un booleen
    expect(codes(verifierMesures(REF, complete({ mesures: { reprises_consigne: -1 } })))).toEqual(["valeur_invalide:reprises_consigne"]);
    expect(codes(verifierMesures(REF, complete({ mesures: { supports_differents: 1.5 } })))).toEqual(["valeur_invalide:supports_differents"]);
    expect(codes(verifierMesures(REF, complete({ mesures: { seance_terminee: false, initiatives_spontanees: true } })))).toEqual([]); // false est une valeur
  });
  it("listes : seules les options du referentiel (5 etapes, 4 modalites)", () => {
    expect(codes(verifierMesures(REF, complete({ mesures: { etapes_cles: ["E1", "E6"] } })))).toEqual(["option_inconnue:etapes_cles"]);
    expect(codes(verifierMesures(REF, complete({ mesures: { modalites_travail: ["trio"] } })))).toEqual(["option_inconnue:modalites_travail"]);
    expect(verifierMesures(REF, complete({ mesures: { etapes_cles: [], modalites_travail: [] } }))).toEqual([]); // aucune etape cochee est une valeur valide
  });
  it("compteurs : entiers positifs ou nuls", () => {
    expect(codes(verifierMesures(REF, complete({ mesures: { ajustements: -1 } })))).toEqual(["valeur_invalide:ajustements"]);
  });
});

describe("brouillon et soumission : le brouillon n'est jamais refuse pour incompletude, la soumission exige tout", () => {
  it("fiche vide : aucune erreur en brouillon", () => {
    expect(verifierMesures(REF, mesuresVides())).toEqual([]);
  });
  it("fiche vide : a la soumission, effectif et toutes les mesures manquent (0 est une valeur, l'absence non)", () => {
    const e = verifierMesures(REF, mesuresVides(), { soumission: true });
    expect(codes(e)).toContain("effectif_requis:effectif_present");
    for (const m of ["duree_seance_s", "temps_actif", "temps_mort", "tache_sortie", "engagement 1", "engagement 3", "erreurs_contenu", "interruptions_discipline", "etapes_cles", "objectif_annonce", "autoevaluation_pairs", "seance_terminee", "reprises_consigne", "supports_differents", "reponses_recueillies", "initiatives_spontanees"]) expect(codes(e)).toContain(`mesure_manquante:${m}`);
    expect(verifierMesures(REF, complete({ mesures: { erreurs_contenu: 0 } }), { soumission: true })).toEqual([]);
  });
  it("taux d'engagement : moyenne des 3 releves sur l'effectif (lexique)", () => {
    expect(tauxEngagement(fiche({ engages: [20, 25, 27] }))).toBe(80); // 72 / 90
    expect(tauxEngagement(fiche({ engages: [20, null, 27] }))).toBeNull();
  });
});
