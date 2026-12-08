/*
 * SOUMISSION : le resultat enregistre est CALCULE PAR LE SERVEUR, jamais pris du formulaire.
 * submit_observation (SQL) fait confiance a son appelant pour l'instantane du resultat ; la garantie est donc dans
 * src/observation/soumission.ts (traiterSoumission), seul point d'entree de l'action. Consigne du directeur de projet :
 * « poster une soumission avec un score et une classe forges, et verifier que la valeur enregistree est celle calculee par le serveur ».
 * Donnees FICTIVES (FICT-T-230, comptes t23-*).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });
import { evaluerFiche } from "../../src/observation/calcul.ts";
import { creerObservation, enregistrerObservation, lireObservation, ErreurObservation } from "../../src/data-access/observation.ts";
import { traiterSoumission } from "../../src/observation/soumission.ts";
import { traiterEnregistrement, CHAMPS_ENREGISTRABLES } from "../../src/observation/enregistrement.ts";
import { etatVide, construirePatch } from "../../src/observation/fiche.ts";

const DOC = JSON.parse(readFileSync("docs/referentiel/referentiel-gdgsr-v1.json", "utf8"));
const VERSION = "TEST-SOUM-23-" + Date.now();
const REF_TEST = { ...DOC, version: { ...DOC.version, code: VERSION } };
const POS = Object.fromEntries(DOC.indicateurs.map((i) => [i.code, 3]));
const MESURES = {
  etapes_cles: ["E1", "E2", "E3"], reformulation: { interroges: 4, capables: 3 }, erreurs_contenu: 0, modalites_travail: ["groupe", "collectif"],
  differenciation: 1, verifications: 3, retroactions: 6, ajustements: 2, questions_haut_niveau: 4, questions_total: 12, participation: 18, interruptions_discipline: 1,
  objectif_annonce: true, autoevaluation_pairs: false, seance_terminee: true, reprises_consigne: 1, supports_differents: 2, reponses_recueillies: 20, initiatives_spontanees: false,
};
const COHERENT = { effectif_present: 30, duree_prevue_s: 3000, duree_seance_s: 3000, temps_actif_s: 2000, temps_mort_s: 600, engages_1: 20, engages_2: 25, engages_3: 27, reussites_sortie: 22, mesures: MESURES, positionnement: POS, faits: {} };

let su, uA, cls, teacher, hier, eval_;
const crees = { units: [], levels: [] };

beforeAll(async () => {
  su = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await su.connect();
  hier = (await su.query("SELECT ((now() AT TIME ZONE 'Africa/Casablanca')::date - 1)::text AS d")).rows[0].d;
  const ins = await su.query("INSERT INTO units (code, name) VALUES ('BENGUERIR-PRIMAIRE', 'x (test 23)') ON CONFLICT (code) DO NOTHING RETURNING id");
  if (ins.rowCount) crees.units.push(ins.rows[0].id);
  uA = (await su.query("SELECT id FROM units WHERE code = 'BENGUERIR-PRIMAIRE'")).rows[0].id;
  const li = await su.query("INSERT INTO levels (code, name) VALUES ('6AP', '6AP (test 23)') ON CONFLICT (code) DO NOTHING RETURNING id");
  if (li.rowCount) crees.levels.push(li.rows[0].id);
  const lvl = (await su.query("SELECT id FROM levels WHERE code = '6AP'")).rows[0].id;
  cls = (await su.query("INSERT INTO classes (unit_id, level_id, name) VALUES ($1, $2, 't23-A') RETURNING id", [uA, lvl])).rows[0].id;
  teacher = (await su.query("INSERT INTO teachers (matricule, nom, prenom) VALUES ('FICT-T-230', 'Fictif 230', 'Enseignant') RETURNING id")).rows[0].id;
  await su.query("INSERT INTO teacher_assignments (unit_id, teacher_id, class_id, discipline, school_year, date_debut) VALUES ($1,$2,$3,'Francais','2026-2027','2026-09-07')", [uA, teacher, cls]);
  eval_ = (await su.query("INSERT INTO users (google_subject, email) VALUES ('t23-eval', 'eval@t23.test') RETURNING id")).rows[0].id;
  await su.query("INSERT INTO user_unit_grants (user_id, unit_id) VALUES ($1,$2)", [eval_, uA]);
  await su.query("INSERT INTO user_roles (user_id, role) VALUES ($1,'evaluateur')", [eval_]);
  const pub = JSON.parse(JSON.stringify(DOC));
  pub.version.code = VERSION;
  await su.query("SELECT publish_observation_referentiel($1::jsonb)", [JSON.stringify(pub)]);
});

afterAll(async () => {
  await su.query("BEGIN");
  await su.query("SET LOCAL session_replication_role = replica");
  await su.query("DELETE FROM observation_evenements WHERE observation_id IN (SELECT id FROM observations WHERE evaluateur_id = $1)", [eval_]);
  await su.query("DELETE FROM observation_etats WHERE observation_id IN (SELECT id FROM observations WHERE evaluateur_id = $1)", [eval_]);
  await su.query("DELETE FROM observations WHERE evaluateur_id = $1", [eval_]);
  const v = (await su.query("SELECT id FROM observation_referentiel_versions WHERE code = $1", [VERSION])).rows[0]?.id;
  if (v) {
    for (const t of ["observation_mesure_options", "observation_mesures", "observation_descripteurs", "observation_illustrations", "observation_indicateurs", "observation_domaines", "observation_classes", "observation_niveaux", "observation_parametres"]) await su.query(`DELETE FROM ${t} WHERE version_id = $1`, [v]);
    await su.query("DELETE FROM observation_referentiel_versions WHERE id = $1", [v]);
  }
  await su.query("DELETE FROM teacher_assignments WHERE teacher_id = $1", [teacher]);
  await su.query("DELETE FROM teacher_status_log WHERE teacher_id = $1", [teacher]);
  await su.query("DELETE FROM teachers WHERE id = $1", [teacher]);
  await su.query("DELETE FROM classes WHERE id = $1", [cls]);
  await su.query("DELETE FROM user_roles WHERE user_id = $1", [eval_]);
  await su.query("DELETE FROM role_audit_log WHERE user_id = $1", [eval_]);
  await su.query("DELETE FROM user_unit_grants WHERE user_id = $1", [eval_]);
  await su.query("DELETE FROM users WHERE id = $1", [eval_]);
  if (crees.levels.length) await su.query("DELETE FROM levels WHERE id = ANY($1)", [crees.levels]);
  if (crees.units.length) await su.query("DELETE FROM units WHERE id = ANY($1)", [crees.units]);
  await su.query("COMMIT");
  await su.end();
  const { getPool } = await import("../../src/data-access/db.ts");
  await getPool().end();
});

async function brouillon(patch = COHERENT) {
  const id = crypto.randomUUID();
  const c = await creerObservation(eval_, { id, classId: cls, teacherId: teacher, discipline: "Francais", mode: "direct", dateSeance: hier, horaire: "09:00" });
  const s = await enregistrerObservation(eval_, id, c.revision, patch);
  return { id, revision: s.revision };
}
const formulaire = (champs) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, typeof v === "string" ? v : JSON.stringify(v));
  return f;
};

describe("le resultat enregistre est calcule par le serveur", () => {
  it("un formulaire qui force score, classe et resultat : la valeur enregistree est CELLE DU SERVEUR", async () => {
    const { id, revision } = await brouillon();
    const calcule = evaluerFiche(REF_TEST, POS, {});
    const FORGE = { score: 100, classe: "A", versionReferentiel: VERSION, forge: true };
    expect(calcule.score).not.toBe(100); // le test n'a de sens que si la valeur forgee differe de la valeur calculee
    await traiterSoumission(eval_, formulaire({ id, revision: String(revision), resultat: FORGE, score: "100", classe: "A", "resultat.score": "100", "resultat.classe": "A" }));
    const o = await lireObservation(eval_, id);
    expect(o.statut).toBe("valide");
    expect(o.resultat.score).toBe(calcule.score);
    expect(o.resultat.classe).toBe(calcule.classe);
    expect(o.resultat.forge).toBeUndefined();
    expect(o.resultat).toEqual(JSON.parse(JSON.stringify(calcule)));
  });

  it("revision differente de la fiche : conflit, rien n'est valide", async () => {
    const { id, revision } = await brouillon();
    await expect(traiterSoumission(eval_, formulaire({ id, revision: String(revision - 1) }))).rejects.toMatchObject({ cause: "conflit", codePg: "EV001" });
    expect((await lireObservation(eval_, id)).statut).toBe("brouillon");
  });

  it("fiche incoherente (engages > effectif) : refus avec la liste des motifs, rien n'est valide", async () => {
    const { id, revision } = await brouillon({ ...COHERENT, engages_2: 99 });
    const e = await traiterSoumission(eval_, formulaire({ id, revision: String(revision) })).catch((x) => x);
    expect(e).toBeInstanceOf(ErreurObservation);
    expect(e.cause).toBe("invalide");
    expect(e.details.length).toBeGreaterThan(0);
    expect((await lireObservation(eval_, id)).statut).toBe("brouillon");
  });

  it("entrees malformees : refus avant toute lecture", async () => {
    await expect(traiterSoumission(eval_, formulaire({ id: "pas-un-uuid", revision: "1" }))).rejects.toMatchObject({ cause: "invalide" });
    await expect(traiterSoumission(eval_, formulaire({ id: crypto.randomUUID(), revision: "abc" }))).rejects.toMatchObject({ cause: "invalide" });
    await expect(traiterSoumission(eval_, formulaire({ id: crypto.randomUUID(), revision: "1" }))).rejects.toMatchObject({ cause: "introuvable" });
  });
});

describe("message de refus lu par l'utilisateur", () => {
  const refus = async (patch) => {
    const { id, revision } = await brouillon(patch);
    return traiterSoumission(eval_, formulaire({ id, revision: String(revision) })).catch((x) => x);
  };
  it("fiche vide : sa propre phrase, sans liste de puces", async () => {
    const e = await refus({});
    expect(e.message).toMatch(/^La fiche est vide/);
    expect(e.details).toEqual([]);
  });
  it("fiche renseignee mais sans positionnement : le compte des indicateurs en tete, intitules en detail", async () => {
    const e = await refus({ ...COHERENT, positionnement: {} });
    expect(e.message).toBe(`La fiche n'est pas validable : ${DOC.indicateurs.length} indicateurs ne sont pas positionnés.`);
    expect(e.details[0]).toMatch(/^I1 — \S/);
  });
  it("fiche partiellement renseignee : le compte des mesures manquantes en tete", async () => {
    const e = await refus({ ...COHERENT, mesures: { erreurs_contenu: 0 }, positionnement: POS });
    const nb = DOC.mesures.filter((m) => m.stockage === "json").length - 1;
    expect(e.message).toBe(`La fiche n'est pas validable : il manque ${nb} mesures.`);
  });
  it("aucun identifiant technique dans le message ni dans le detail", async () => {
    const e = await refus({ effectif_present: 30, duree_seance_s: 100, temps_actif_s: 80, temps_mort_s: 80 });
    for (const t of [e.message, ...e.details]) expect(t).not.toMatch(/[a-z]+_[a-z_]+|engagement [0-9]/);
  });
});

describe("enregistrement continu (?/enregistrer)", () => {
  const nouvelle = async () => {
    const id = crypto.randomUUID();
    const c = await creerObservation(eval_, { id, classId: cls, teacherId: teacher, discipline: "Francais", mode: "differe", dateSeance: hier, horaire: "09:00" });
    return { id, revision: c.revision };
  };
  const enregistrer = (id, revision, patch) => traiterEnregistrement(eval_, formulaire({ id, revision: String(revision), patch: typeof patch === "string" ? patch : JSON.stringify(patch) }));
  const erreur = (p) => p.then(() => null, (e) => e);

  it("un patch valide est enregistre : la revision avance et l'horodatage du serveur est une chaine ISO", async () => {
    const { id, revision } = await nouvelle();
    const r = await enregistrer(id, revision, { effectif_present: 28 });
    expect(r.revision).toBe(revision + 1);
    expect(typeof r.maj_le).toBe("string");
    expect(Number.isNaN(new Date(r.maj_le).getTime())).toBe(false);
    expect((await lireObservation(eval_, id)).effectif_present).toBe(28);
  });
  it("une fiche vierge n'ecrit AUCUNE mesure : « absent n'est pas 0 »", async () => {
    const { id, revision } = await nouvelle();
    await enregistrer(id, revision, construirePatch(etatVide()));
    const o = await lireObservation(eval_, id);
    expect(o.mesures).toEqual({});
    for (const c of ["effectif_present", "duree_seance_s", "temps_actif_s", "temps_mort_s", "engages_1", "reussites_sortie"]) expect(o[c], c).toBeNull();
  });
  it("une fiche remplie par l'ecran passe la validation du serveur, de bout en bout", async () => {
    const { id, revision } = await nouvelle();
    const e = etatVide();
    Object.assign(e, { effectif_present: 30, duree_seance_s: 3000, temps_actif_s: 2000, temps_mort_s: 600, engages: [20, 25, 27], reussites_sortie: 22, mesures: MESURES, positionnement: POS });
    const r = await enregistrer(id, revision, construirePatch(e));
    await traiterSoumission(eval_, formulaire({ id, revision: String(r.revision) }));
    expect((await lireObservation(eval_, id)).statut).toBe("valide");
  });
  it.each([["horaire", { horaire: "10:00" }], ["date_seance", { date_seance: "2026-01-01" }], ["un champ inconnu", { statut: "valide" }], ["resultat", { resultat: { score: 100 } }]])(
    "%s : refuse (champ non modifiable depuis l'ecran)", async (_n, patch) => {
      const { id, revision } = await nouvelle();
      expect(await erreur(enregistrer(id, revision, patch))).toMatchObject({ cause: "invalide" });
    });
  it("la liste des champs enregistrables n'inclut ni la date, ni l'heure, ni le statut, ni le resultat", () => {
    for (const k of ["horaire", "date_seance", "statut", "resultat", "mode", "revision"]) expect(CHAMPS_ENREGISTRABLES.has(k), k).toBe(false);
  });
  it.each([["effectif a 0", { effectif_present: 0 }], ["duree negative", { temps_actif_s: -5 }], ["engage negatif", { engages_1: -1 }]])(
    "%s : refuse par la base (23514), rien n'est enregistre", async (_n, patch) => {
      const { id, revision } = await nouvelle();
      expect(await erreur(enregistrer(id, revision, patch))).toMatchObject({ cause: "invalide", codePg: "23514" });
      expect((await lireObservation(eval_, id)).revision).toBe(revision);
    });
  it.each([["JSON illisible", "{pas du json"], ["un tableau", "[]"], ["null", "null"], ["une chaine", '"x"']])("patch %s : refuse", async (_n, brut) => {
    const { id, revision } = await nouvelle();
    expect(await erreur(enregistrer(id, revision, brut))).toMatchObject({ cause: "invalide" });
  });
  it("revision perimee : conflit EV001, rien n'est ecrase", async () => {
    const { id, revision } = await nouvelle();
    await enregistrer(id, revision, { effectif_present: 20 });
    expect(await erreur(enregistrer(id, revision, { effectif_present: 99 }))).toMatchObject({ cause: "conflit", codePg: "EV001" });
    expect((await lireObservation(eval_, id)).effectif_present).toBe(20);
  });
  it("fiche validee : etat (55006), lecture seule", async () => {
    const { id, revision } = await brouillon();
    await traiterSoumission(eval_, formulaire({ id, revision: String(revision) }));
    expect(await erreur(enregistrer(id, revision + 1, { effectif_present: 5 }))).toMatchObject({ cause: "etat" });
  });
  it.each([["identifiant", { id: "pas-un-uuid", revision: "1" }], ["revision", { id: "2f1c0a6e-5b0c-4d57-9c40-8d8a1e6f9b01", revision: "abc" }]])("%s mal forme : refuse avant toute ecriture", async (_n, champs) => {
    expect(await erreur(traiterEnregistrement(eval_, formulaire({ ...champs, patch: "{}" })))).toMatchObject({ cause: "invalide" });
  });
});

describe("point d'entree unique", () => {
  const fichiers = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return n === "node_modules" || n === ".svelte-kit" ? [] : statSync(p).isDirectory() ? fichiers(p) : /\.(ts|svelte|js)$/.test(n) ? [p] : []; });
  it("seuls la couche d'acces et le service de soumission mentionnent soumettreObservation ; l'action passe par traiterSoumission", () => {
    const hits = [...fichiers("src"), ...fichiers("portail/src")].filter((p) => readFileSync(p, "utf8").includes("soumettreObservation")).map((p) => p.replaceAll("\\", "/"));
    expect(hits.sort()).toEqual(["src/data-access/observation.ts", "src/observation/soumission.ts"]);
  });
});
