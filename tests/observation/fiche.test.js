/*
 * Modele pur de la fiche en saisie (src/observation/fiche.ts) : « absent n'est pas 0 », controles pilotes par le referentiel,
 * patch canonique identique en direct et en differe. Tests voisins : mesures.test.js (coherences), libelles.test.js (textes).
 * Consigne du directeur de projet : lot 2, ecran de saisie ; les 23 mesures, aucune estimation « a l'impression ».
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  etatVide, parseEntier, parseDuree, decomposerDuree, secondesDepuisMs, formaterDuree, basculerOption, aucuneOption,
  plan, construirePatch, depuisLigne, versMesuresFiche, memePatch,
} from "../../src/observation/fiche.ts";
import { verifierMesures } from "../../src/observation/mesures.ts";

const REF = JSON.parse(readFileSync("docs/referentiel/referentiel-gdgsr-v1.json", "utf8"));
const DEFS = REF.mesures;
const JSON_DEFS = DEFS.filter((d) => d.stockage === "json");
const PERMISES = ["date_seance", "horaire", "duree_prevue_s", "objet", "effectif_present", "duree_seance_s", "temps_actif_s", "temps_mort_s", "engages_1", "engages_2", "engages_3", "reussites_sortie", "mesures", "notes", "positionnement", "faits"];

const valeur = (m) => (m.type === "case" ? true : m.type === "liste" ? [m.options[0].code] : m.type === "ratio" ? { interroges: 4, capables: 3 } : 1);
/** fiche entierement renseignee et coherente */
function complete() {
  const e = etatVide();
  Object.assign(e, { effectif_present: 30, duree_seance_s: 3000, temps_actif_s: 2000, temps_mort_s: 600, engages: [20, 25, 27], reussites_sortie: 22 });
  for (const m of JSON_DEFS) e.mesures[m.code] = valeur(m);
  e.mesures.questions_haut_niveau = 2;
  e.mesures.questions_total = 5;
  e.mesures.reponses_recueillies = 20;
  e.mesures.participation = 18;
  return e;
}
const manquantes = (e) => verifierMesures(REF, versMesuresFiche(e), { soumission: true }).filter((x) => x.code === "mesure_manquante").map((x) => x.mesure);

describe("saisie brute : un champ vide est NON RENSEIGNE, jamais 0", () => {
  it.each([["", null], ["  ", null], ["0", 0], ["12", 12], [" 7 ", 7]])("entier %j -> %j", (brut, attendu) => expect(parseEntier(brut)).toEqual({ ok: true, valeur: attendu }));
  it.each([["-3"], ["12,5"], ["1.5"], ["abc"], ["1e3"], ["12345678901"]])("entier %j est refuse", (brut) => expect(parseEntier(brut)).toEqual({ ok: false }));
  it.each([[null], [undefined]])("entier %j : non renseigne", (v) => expect(parseEntier(v)).toEqual({ ok: true, valeur: null }));
  it.each([
    ["", "", null], ["2", "5", 125], ["0", "0", 0], ["10", "", 600], ["", "30", 30], ["0", "59", 59],
  ])("duree %j min %j s -> %j", (m, s, attendu) => expect(parseDuree(m, s)).toEqual({ ok: true, valeur: attendu }));
  it.each([["1", "60"], ["1", "75"], ["-1", "0"], ["1", "-5"], ["x", "0"], ["1,5", "0"]])("duree %j min %j s est refusee", (m, s) => expect(parseDuree(m, s)).toEqual({ ok: false }));
  it("decomposer puis parser redonne la meme duree (toutes les secondes d'une heure)", () => {
    const fautes = [];
    for (let s = 0; s <= 3600; s++) {
      const { min, sec } = decomposerDuree(s);
      const r = parseDuree(min, sec);
      if (!r.ok || r.valeur !== s) fautes.push(s);
    }
    expect(fautes).toEqual([]);
  });
  it("decomposer null : deux champs vides", () => expect(decomposerDuree(null)).toEqual({ min: "", sec: "" }));
  it.each([[0, 0], [999, 0], [1000, 1], [125400, 125], [-5, 0]])("chronometre %i ms -> %i s (troncature)", (ms, s) => expect(secondesDepuisMs(ms)).toBe(s));
  it.each([[0, "00:00"], [59, "00:59"], [725, "12:05"], [3600, "60:00"]])("%i s s'affiche %s", (s, t) => expect(formaterDuree(s)).toBe(t));
});

describe("liste d'options : « aucune » est une reponse, decocher la derniere revient a non renseigne", () => {
  it("cocher la premiere option", () => expect(basculerOption(undefined, "E1")).toEqual(["E1"]));
  it("cocher plusieurs options", () => expect(basculerOption(["E1"], "E3")).toEqual(["E1", "E3"]));
  it("decocher une option parmi plusieurs", () => expect(basculerOption(["E1", "E3"], "E1")).toEqual(["E3"]));
  it("decocher la derniere : non renseigne (undefined), pas []", () => expect(basculerOption(["E1"], "E1")).toBeUndefined());
  it("« aucune » est la reponse explicite []", () => expect(aucuneOption()).toEqual([]));
});

describe("plan des controles : pilote par le referentiel", () => {
  const p = plan(REF);
  const tous = p.groupes.flatMap((g) => g.controles);
  const avec = (extra) => plan({ ...REF, mesures: [...DEFS, extra] });
  it("le referentiel de reference n'a aucune mesure inconnue", () => expect(p.inconnues).toEqual([]));
  it("les 23 mesures ont chacune un controle, une seule fois", () => expect(tous.map((c) => c.def.code).sort()).toEqual(DEFS.map((d) => d.code).sort()));
  it("les sept types de mesure sont tous presents (aucun n'est oublie)", () => {
    expect([...new Set(tous.map((c) => c.def.type))].sort()).toEqual(["case", "compteur", "duree", "liste", "ratio", "ratio_effectif", "releves"]);
  });
  it("les groupes suivent l'ordre des indicateurs", () => {
    expect(p.groupes.map((g) => g.indicateur)).toEqual(REF.indicateurs.map((i) => i.code).filter((c) => DEFS.some((d) => d.indicateur === c)));
  });
  it.each(p.groupes.map((g) => [g.indicateur, g.intitule]))("le groupe %s est nomme par son intitule", (_c, intitule) => expect(intitule).toMatch(/^I\d+ — \S/));
  it.each(Object.entries({ temps_actif: "temps_actif_s", temps_mort: "temps_mort_s", engagement: "engages", tache_sortie: "reussites_sortie" }))(
    "la mesure %s est stockee dans la colonne %s", (code, col) => expect(tous.find((c) => c.def.code === code).emplacement).toBe(col));
  it("les mesures en json vont dans « mesures »", () => expect(tous.filter((c) => c.def.stockage === "json").every((c) => c.emplacement === "mesures")).toBe(true));
  it("un type inconnu n'est PAS ignore en silence : il est signale", () => {
    expect(avec({ code: "nouvelle", libelle: "N", type: "curseur", indicateur: "I1", stockage: "json", position: 99 }).inconnues).toEqual([{ code: "nouvelle", raison: "type de mesure inconnu : curseur" }]);
  });
  it("une colonne inconnue est signalee", () => {
    expect(avec({ code: "poids_cartable", libelle: "N", type: "duree", indicateur: "I1", stockage: "colonne", position: 99 }).inconnues.map((x) => x.code)).toEqual(["poids_cartable"]);
  });
  it("un stockage inconnu est signale", () => {
    expect(avec({ code: "x", libelle: "N", type: "case", indicateur: "I1", stockage: "ailleurs", position: 99 }).inconnues.map((x) => x.code)).toEqual(["x"]);
  });
  it("une mesure d'un indicateur inconnu du referentiel reste visible", () => {
    expect(avec({ code: "orpheline", libelle: "O", type: "case", indicateur: "I99", stockage: "json", position: 99 }).groupes.flatMap((g) => g.controles).some((c) => c.def.code === "orpheline")).toBe(true);
  });
});

describe("absent n'est pas 0 : une fiche vierge n'ecrit aucune mesure", () => {
  const patch = construirePatch(etatVide());
  it("aucune cle dans « mesures »", () => expect(patch.mesures).toEqual({}));
  it.each(["effectif_present", "duree_prevue_s", "duree_seance_s", "temps_actif_s", "temps_mort_s", "engages_1", "engages_2", "engages_3", "reussites_sortie", "objet"])(
    "%s reste null (pas 0)", (champ) => expect(patch[champ]).toBeNull());
  it("positionnement et faits : vides", () => {
    expect(patch.positionnement).toEqual({});
    expect(patch.faits).toEqual({});
  });
  it("notes : vides", () => expect(patch.notes).toEqual([]));
  it("a la soumission, tout manque : 19 mesures en json, 3 colonnes de mesure, la duree totale et les 3 releves d'engagement", () => {
    expect(JSON_DEFS).toHaveLength(19);
    expect(manquantes(etatVide())).toHaveLength(19 + 3 + 1 + 3); // l'effectif est signale a part (effectif_requis)
  });
  it("0, faux et liste vide sont des REPONSES, pas des absences", () => {
    const e = complete();
    for (const m of JSON_DEFS) e.mesures[m.code] = m.type === "case" ? false : m.type === "liste" ? [] : m.type === "ratio" ? { interroges: 3, capables: 0 } : 0;
    Object.assign(e, { engages: [0, 0, 0], reussites_sortie: 0, temps_actif_s: 0, temps_mort_s: 0 });
    expect(manquantes(e)).toEqual([]);
  });
  it.each([[null], [undefined]])("une cle a %j dans « mesures » n'est jamais ecrite", (v) => {
    const e = complete();
    e.mesures.verifications = v;
    expect(Object.keys(construirePatch(e).mesures)).not.toContain("verifications");
  });
});

describe("fiche complete : passe les controles de soumission du serveur", () => {
  it("aucune erreur, soumission comprise", () => expect(verifierMesures(REF, versMesuresFiche(complete()), { soumission: true })).toEqual([]));
  it.each(JSON_DEFS.map((d) => [d.code]))("sans la mesure %s : exactement elle manque", (code) => {
    const e = complete();
    delete e.mesures[code];
    expect(manquantes(e)).toEqual([code]);
  });
  it.each([["temps_actif", { temps_actif_s: null }], ["temps_mort", { temps_mort_s: null }], ["tache_sortie", { reussites_sortie: null }], ["duree_seance_s", { duree_seance_s: null }]])(
    "sans %s : exactement elle manque", (code, retrait) => expect(manquantes({ ...complete(), ...retrait })).toEqual([code]));
  it.each([[0], [1], [2]])("sans le releve d'engagement %i : exactement lui manque", (i) => {
    const e = complete();
    e.engages[i] = null;
    expect(manquantes(e)).toEqual([`engagement ${i + 1}`]);
  });
});

describe("patch canonique", () => {
  it("les cles du patch sont toutes dans la liste blanche de save_observation", () => {
    expect(Object.keys(construirePatch(complete())).filter((k) => !PERMISES.includes(k))).toEqual([]);
  });
  it.each(["horaire", "date_seance"])("%s n'y est JAMAIS (base de la mesure de conformite des 48 h)", (k) => expect(Object.keys(construirePatch(complete()))).not.toContain(k));
  it("tous les nombres du patch sont des entiers positifs ou nuls", () => {
    const fautes = Object.entries(construirePatch(complete())).filter(([, v]) => typeof v === "number" && !(Number.isInteger(v) && v >= 0)).map(([k]) => k);
    expect(fautes).toEqual([]);
  });
  it("aller-retour : etat -> patch -> ligne -> meme patch", () => {
    const p = construirePatch(complete());
    expect(JSON.parse(JSON.stringify(construirePatch(depuisLigne(p))))).toEqual(JSON.parse(JSON.stringify(p)));
  });
  it.each(JSON_DEFS.map((d) => [d.code]))("aller-retour de la mesure %s", (code) => {
    const e = complete();
    expect(depuisLigne(construirePatch(e)).mesures[code]).toEqual(e.mesures[code]);
  });
  it("direct et differe : memes valeurs, MEME patch (125,4 s au chronometre = 2 min 5 s saisies)", () => {
    const direct = complete();
    direct.temps_actif_s = secondesDepuisMs(125400);
    const differe = complete();
    differe.temps_actif_s = parseDuree("2", "5").valeur;
    expect(JSON.stringify(construirePatch(direct))).toBe(JSON.stringify(construirePatch(differe)));
  });
  it("memePatch reconnait deux fiches identiques", () => expect(memePatch(complete(), complete())).toBe(true));
  it("memePatch distingue deux fiches differentes", () => {
    const b = complete();
    b.mesures.verifications = 9;
    expect(memePatch(complete(), b)).toBe(false);
  });
  it("un fait vide n'est pas ecrit", () => {
    const e = complete();
    e.faits = { I1: "", I2: "observe" };
    expect(construirePatch(e).faits).toEqual({ I2: "observe" });
  });
  it("une valeur de positionnement absente n'est pas ecrite", () => {
    const e = complete();
    e.positionnement = { I1: 3, I2: undefined };
    expect(construirePatch(e).positionnement).toEqual({ I1: 3 });
  });
});
