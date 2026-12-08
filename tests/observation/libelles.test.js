/*
 * Libelles lisibles : aucun identifiant technique ne doit atteindre un utilisateur (retour du passage navigateur, 2026-12-08 :
 * duree_seance_s, temps_actif, tache_sortie, « engagement 1 » et « I1 : » nu s'affichaient a l'ecran). Fonctions pures, sans base.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { verifier } from "../../src/observation/calcul.ts";
import { verifierMesures, mesuresVides } from "../../src/observation/mesures.ts";
import { libelleChamp, intituleIndicateur, formaterDate, formaterHoraire, expliquerRefus } from "../../src/observation/libelles.ts";

const REF = JSON.parse(readFileSync("docs/referentiel/referentiel-gdgsr-v1.json", "utf8"));
const COLONNES = ["effectif_present", "duree_seance_s", "temps_actif_s", "temps_mort_s", "reussites_sortie"];
// tout ce qui est un identifiant technique : codes de mesure du referentiel, colonnes, releves « engagement N »
// (les codes d'un seul mot, comme « engagement » ou « participation », sont aussi des mots francais : seuls les codes composes les identifient)
const TECHNIQUES = [...REF.mesures.map((m) => m.code).filter((c) => c.includes("_")), ...COLONNES];
const MOT_TECHNIQUE = /[a-z]+_[a-z_]+/; // snake_case : jamais dans une phrase francaise
const JSON_DEFS = REF.mesures.filter((m) => m.stockage === "json");
const valeurValide = (m) => (m.type === "case" ? true : m.type === "liste" ? [m.options[0].code] : m.type === "ratio" ? { interroges: 4, capables: 3 } : 1);
const mesuresCompletes = () => Object.fromEntries(JSON_DEFS.map((m) => [m.code, valeurValide(m)]));
const colonnesCompletes = { effectif_present: 30, duree_seance_s: 3000, temps_actif_s: 2000, temps_mort_s: 600, engages: [20, 25, 27], reussites_sortie: 22 };
const fiche = (o = {}) => ({ ...mesuresVides(), ...colonnesCompletes, ...o });

describe("dates et heures", () => {
  it.each([
    ["2026-12-08", "8 décembre 2026"],
    ["2026-12-01", "1er décembre 2026"],
    ["2027-02-28", "28 février 2027"],
    ["2026-08-15", "15 août 2026"],
  ])("%s -> %s", (iso, attendu) => expect(formaterDate(iso)).toBe(attendu));
  it.each([[null], [undefined], [""], ["Tue Dec 08 2026 00:00:00 GMT+0000"]])("entree %j : jamais un objet Date en anglais", (v) => expect(formaterDate(v)).toBe("date inconnue"));
  it.each([["10:30:00", "10 h 30"], ["08:05", "8 h 05"], ["00:00:00", "0 h 00"]])("%s -> %s", (h, attendu) => expect(formaterHoraire(h)).toBe(attendu));
  it.each([[null], [undefined]])("horaire %j : null (l'ecran l'indique, il n'invente pas minuit)", (h) => expect(formaterHoraire(h)).toBeNull());
});

describe("libelles du referentiel", () => {
  it("le referentiel compte bien 23 mesures", () => expect(REF.mesures).toHaveLength(23));
  it.each(REF.mesures.map((m) => [m.code, m]))("la mesure %s a un libelle lisible, different de son code", (_c, m) => {
    expect(m.libelle).toBeTruthy();
    expect(m.libelle).not.toBe(m.code);
    expect(m.libelle).not.toMatch(MOT_TECHNIQUE);
  });
  it.each(REF.mesures.map((m) => [m.code, m]))("libelleChamp(%s) rend le libelle du referentiel", (_c, m) => expect(libelleChamp(REF, m.code)).toBe(m.libelle));
  it.each(COLONNES)("le champ %s a un libelle lisible", (c) => {
    expect(libelleChamp(REF, c)).not.toBe(c);
    expect(libelleChamp(REF, c)).not.toMatch(MOT_TECHNIQUE);
  });
  it.each([[1, "début"], [2, "milieu"], [3, "fin"]])("le releve d'engagement %i est dit « %s »", (n, mot) => {
    expect(libelleChamp(REF, `engagement ${n}`)).toContain(mot);
    expect(libelleChamp(REF, `engagement ${n}`)).not.toMatch(/^engagement \d$/);
  });
  it("un indicateur est nomme par son intitule : « I7 — Évaluation formative... »", () => {
    expect(intituleIndicateur(REF, "I7")).toBe(`I7 — ${REF.indicateurs.find((i) => i.code === "I7").libelle}`);
  });
  it("un indicateur inconnu garde son code (jamais d'exception)", () => expect(intituleIndicateur(REF, "I99")).toBe("I99"));
});

// chaque scenario produit des messages destines a l'utilisateur ; aucun ne doit contenir d'identifiant technique
const scenarios = {
  "fiche vide, a la soumission": () => verifierMesures(REF, mesuresVides(), { soumission: true }).map((e) => e.message),
  "valeurs non entieres sur chaque champ": () =>
    verifierMesures(REF, { ...mesuresVides(), effectif_present: -1, duree_seance_s: 1.5, temps_actif_s: -2, temps_mort_s: "x", engages: [-1, 2.5, "y"], reussites_sortie: -3 }).map((e) => e.message),
  "durees et engagements depassant les bornes": () =>
    verifierMesures(REF, { ...mesuresVides(), effectif_present: 10, duree_seance_s: 100, temps_actif_s: 80, temps_mort_s: 80, engages: [11, 12, 13], reussites_sortie: 11 }).map((e) => e.message),
  "mesures du referentiel invalides": () =>
    verifierMesures(REF, { ...mesuresVides(), effectif_present: 10, mesures: { reprises_consigne: -1, etapes_cles: ["E9"], reformulation: { interroges: 9, capables: 10 }, reponses_recueillies: 99, participation: 99, objectif_annonce: "oui", questions_haut_niveau: 9, questions_total: 3 } }).map((e) => e.message),
  "positionnement vide": () => verifier(REF, {}, {}).map((e) => e.message),
  "positionnement invalide (NO sur critique, niveau 1 sans faits, trop de NO)": () => {
    const pos = Object.fromEntries(REF.indicateurs.map((i) => [i.code, "NO"]));
    pos.I1 = 1;
    pos.I2 = 7;
    return verifier(REF, pos, {}).map((e) => e.message);
  },
};
describe("aucun identifiant technique dans les messages destines a l'utilisateur", () => {
  it.each(Object.keys(scenarios))("%s", (nom) => {
    const messages = scenarios[nom]();
    expect(messages.length).toBeGreaterThan(0);
    for (const m of messages) {
      expect(m, m).not.toMatch(MOT_TECHNIQUE);
      expect(m, m).not.toMatch(/engagement [0-9]/);
      for (const t of TECHNIQUES) expect(m.includes(t), `${m} contient « ${t} »`).toBe(false);
      // un code d'indicateur n'apparait jamais nu : toujours suivi de son intitule
      for (const code of m.match(/\bI\d+\b/g) ?? []) expect(m, m).toMatch(new RegExp(`\\b${code} — \\S`));
    }
  });
});

describe("message de refus : fiche vide, fiche partielle", () => {
  const sansLes = (n) => Object.fromEntries(JSON_DEFS.slice(n).map((m) => [m.code, valeurValide(m)]));
  const refus = (f, pos = {}) => expliquerRefus(REF, verifierMesures(REF, f, { soumission: true }), verifier(REF, pos, {}), false);
  it("fiche vide : une phrase qui lui est propre", () => {
    const r = expliquerRefus(REF, verifierMesures(REF, mesuresVides(), { soumission: true }), verifier(REF, {}, {}), true);
    expect(r.message).toMatch(/^La fiche est vide/);
    expect(r.message).toContain(`${REF.indicateurs.length} indicateurs`);
  });
  it("fiche vide : aucune liste de puces", () => {
    expect(expliquerRefus(REF, verifierMesures(REF, mesuresVides(), { soumission: true }), verifier(REF, {}, {}), true).details).toEqual([]);
  });
  it("fiche partielle : le compte de mesures manquantes est en tete", () => {
    const pos = Object.fromEntries(REF.indicateurs.map((i) => [i.code, 3]));
    const r = refus(fiche({ mesures: sansLes(3) }), pos);
    expect(r.message).toBe("La fiche n'est pas validable : il manque 3 mesures.");
  });
  it("fiche partielle : le detail liste chaque mesure manquante", () => {
    const pos = Object.fromEntries(REF.indicateurs.map((i) => [i.code, 3]));
    const r = refus(fiche({ mesures: sansLes(3) }), pos);
    expect(r.details).toHaveLength(3);
    for (const m of JSON_DEFS.slice(0, 3)) expect(r.details.some((d) => d.startsWith(m.libelle))).toBe(true);
  });
  it("une seule mesure manquante : singulier", () => {
    const pos = Object.fromEntries(REF.indicateurs.map((i) => [i.code, 3]));
    expect(refus(fiche({ mesures: sansLes(1) }), pos).message).toBe("La fiche n'est pas validable : il manque 1 mesure.");
  });
  it("trois releves d'engagement manquants comptent pour UNE mesure", () => {
    const pos = Object.fromEntries(REF.indicateurs.map((i) => [i.code, 3]));
    const f = fiche({ engages: [null, null, null], mesures: mesuresCompletes() });
    expect(verifierMesures(REF, f, { soumission: true }).filter((x) => x.code === "mesure_manquante")).toHaveLength(3);
    expect(refus(f, pos).message).toBe("La fiche n'est pas validable : il manque 1 mesure.");
  });
  it("indicateurs non positionnes : comptes eux aussi", () => {
    expect(refus(fiche({ mesures: mesuresCompletes() }), { I1: 3 }).message).toBe(`La fiche n'est pas validable : ${REF.indicateurs.length - 1} indicateurs ne sont pas positionnés.`);
  });
  it("une incoherence (et non un manque) : « point a corriger », pas « mesure manquante »", () => {
    const pos = Object.fromEntries(REF.indicateurs.map((i) => [i.code, 3]));
    const f = fiche({ duree_seance_s: 100, temps_actif_s: 80, temps_mort_s: 80, mesures: mesuresCompletes() });
    expect(refus(f, pos).message).toBe("La fiche n'est pas validable : 1 point est à corriger.");
  });
});

describe("les pages n'affichent ni objet Date brut ni numero de revision", () => {
  const fichiers = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? fichiers(p) : n.endsWith(".svelte") ? [p] : []; });
  const pages = fichiers("portail/src/routes/observations");
  it("des pages d'observation existent", () => expect(pages.length).toBeGreaterThan(0));
  it.each(pages)("%s : pas d'affichage brut de la date ni de la revision", (p) => {
    const t = readFileSync(p, "utf8");
    expect(t).not.toMatch(/\{o\.date_seance\}/);
    expect(t).not.toMatch(/révision \{/);
  });
});
