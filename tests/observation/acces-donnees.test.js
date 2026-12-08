/*
 * Fonctions d'acces aux donnees d'observation (src/data-access/observation.ts), contre la base de test, par app_role :
 * cycle complet creer -> enregistrer -> soumettre -> lire ; traduction des erreurs de la base en causes typees
 * (conflit de revision, etat interdit, refus, donnee invalide) ; liste/lecture restreintes par la vue ; reouverture.
 * Donnees FICTIVES (FICT-T-220, comptes t22-*).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });
import { evaluerFiche } from "../../src/observation/calcul.ts";
import {
  creerObservation, enregistrerObservation, soumettreObservation, demanderReouverture, deciderReouverture,
  listerObservations, lireObservation, lireAffectationsObservables, lireReferentielObservation, lireMesRoles, ErreurObservation, traduireErreurPg,
} from "../../src/data-access/observation.ts";

const DOC = JSON.parse(readFileSync("docs/referentiel/referentiel-gdgsr-v1.json", "utf8"));
const VERSION = "TEST-ACCES-22-" + Date.now();
const REF_TEST = { ...DOC, version: { ...DOC.version, code: VERSION } };
const POS = Object.fromEntries(DOC.indicateurs.map((i) => [i.code, 3]));
const MESURES = {
  etapes_cles: ["E1", "E2", "E3"], reformulation: { interroges: 4, capables: 3 }, erreurs_contenu: 0, modalites_travail: ["groupe", "collectif"],
  differenciation: 1, verifications: 3, retroactions: 6, ajustements: 2, questions_haut_niveau: 4, questions_total: 12, participation: 18, interruptions_discipline: 1,
  objectif_annonce: true, autoevaluation_pairs: false, seance_terminee: true, reprises_consigne: 1, supports_differents: 2, reponses_recueillies: 20, initiatives_spontanees: false,
};
const COHERENT = { effectif_present: 30, duree_prevue_s: 3000, duree_seance_s: 3000, temps_actif_s: 2000, temps_mort_s: 600, engages_1: 20, engages_2: 25, engages_3: 27, reussites_sortie: 22, mesures: MESURES, positionnement: POS, faits: {} };

let su, uA, lvl, cls, teacher, hier;
const U = {};
const crees = { units: [], levels: [] };
const cause = async (p) => { try { await p; return "OK"; } catch (e) { return e instanceof ErreurObservation ? e.cause : "autre:" + (e.code ?? e.message); } };

beforeAll(async () => {
  su = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await su.connect();
  hier = (await su.query("SELECT ((now() AT TIME ZONE 'Africa/Casablanca')::date - 1)::text AS d")).rows[0].d;
  const ins = await su.query("INSERT INTO units (code, name) VALUES ('BENGUERIR-PRIMAIRE', 'x (test 22)') ON CONFLICT (code) DO NOTHING RETURNING id");
  if (ins.rowCount) crees.units.push(ins.rows[0].id);
  uA = (await su.query("SELECT id FROM units WHERE code = 'BENGUERIR-PRIMAIRE'")).rows[0].id;
  const li = await su.query("INSERT INTO levels (code, name) VALUES ('6AP', '6AP (test 22)') ON CONFLICT (code) DO NOTHING RETURNING id");
  if (li.rowCount) crees.levels.push(li.rows[0].id);
  lvl = (await su.query("SELECT id FROM levels WHERE code = '6AP'")).rows[0].id;
  cls = (await su.query("INSERT INTO classes (unit_id, level_id, name) VALUES ($1, $2, 't22-A') RETURNING id", [uA, lvl])).rows[0].id;
  teacher = (await su.query("INSERT INTO teachers (matricule, nom, prenom) VALUES ('FICT-T-220', 'Fictif 220', 'Enseignant') RETURNING id")).rows[0].id;
  await su.query("INSERT INTO teacher_assignments (unit_id, teacher_id, class_id, discipline, school_year, date_debut) VALUES ($1,$2,$3,'Francais','2026-2027','2026-09-07')", [uA, teacher, cls]);
  const noms = ["eval", "autre", "dir", "dir2"];
  const us = await su.query("INSERT INTO users (google_subject, email) SELECT 't22-' || n, n || '@t22.test' FROM unnest($1::text[]) n RETURNING id, google_subject", [noms]);
  for (const n of noms) U[n] = us.rows.find((r) => r.google_subject === "t22-" + n).id;
  for (const n of noms) await su.query("INSERT INTO user_unit_grants (user_id, unit_id) VALUES ($1,$2)", [U[n], uA]);
  await su.query("INSERT INTO user_roles (user_id, role) VALUES ($1,'evaluateur'), ($2,'evaluateur'), ($3,'direction_pedagogique'), ($4,'direction_pedagogique')", [U.eval, U.autre, U.dir, U.dir2]);
  const pub = JSON.parse(JSON.stringify(DOC));
  pub.version.code = VERSION;
  await su.query("SELECT publish_observation_referentiel($1::jsonb)", [JSON.stringify(pub)]);
});

afterAll(async () => {
  await su.query("BEGIN");
  await su.query("SET LOCAL session_replication_role = replica");
  const ids = Object.values(U);
  await su.query("DELETE FROM observation_evenements WHERE observation_id IN (SELECT id FROM observations WHERE evaluateur_id = ANY($1))", [ids]);
  await su.query("DELETE FROM observation_etats WHERE observation_id IN (SELECT id FROM observations WHERE evaluateur_id = ANY($1))", [ids]);
  await su.query("DELETE FROM observations WHERE evaluateur_id = ANY($1)", [ids]);
  const v = (await su.query("SELECT id FROM observation_referentiel_versions WHERE code = $1", [VERSION])).rows[0]?.id;
  if (v) {
    for (const t of ["observation_mesure_options", "observation_mesures", "observation_descripteurs", "observation_illustrations", "observation_indicateurs", "observation_domaines", "observation_classes", "observation_niveaux", "observation_parametres"]) await su.query(`DELETE FROM ${t} WHERE version_id = $1`, [v]);
    await su.query("DELETE FROM observation_referentiel_versions WHERE id = $1", [v]);
  }
  await su.query("DELETE FROM teacher_assignments WHERE teacher_id = $1", [teacher]);
  await su.query("DELETE FROM teacher_status_log WHERE teacher_id = $1", [teacher]);
  await su.query("DELETE FROM teachers WHERE id = $1", [teacher]);
  await su.query("DELETE FROM classes WHERE id = $1", [cls]);
  await su.query("DELETE FROM user_roles WHERE user_id = ANY($1)", [ids]);
  await su.query("DELETE FROM role_audit_log WHERE user_id = ANY($1)", [ids]);
  await su.query("DELETE FROM user_unit_grants WHERE user_id = ANY($1)", [ids]);
  await su.query("DELETE FROM users WHERE id = ANY($1)", [ids]);
  if (crees.levels.length) await su.query("DELETE FROM levels WHERE id = ANY($1)", [crees.levels]);
  if (crees.units.length) await su.query("DELETE FROM units WHERE id = ANY($1)", [crees.units]);
  await su.query("COMMIT");
  await su.end();
  const { getPool } = await import("../../src/data-access/db.ts");
  await getPool().end();
});

const nouvelle = (user = "eval", mode = "direct") => {
  const id = crypto.randomUUID();
  return creerObservation(U[user], { id, classId: cls, teacherId: teacher, discipline: "Francais", mode, dateSeance: hier, horaire: "09:00" }).then((c) => ({ id, ...c }));
};
const valider = async (id, rev) => soumettreObservation(U.eval, id, rev, evaluerFiche(REF_TEST, POS, {}));

describe("cycle complet par les fonctions d'acces", () => {
  it("creer (idempotent) -> enregistrer -> soumettre -> lire ; le serveur fixe l'etat valide", async () => {
    const c = await nouvelle();
    expect(c).toMatchObject({ statut: "brouillon", mode: "direct" });
    const rejeu = await creerObservation(U.eval, { id: c.id, classId: cls, teacherId: teacher, discipline: "Francais", mode: "direct", dateSeance: hier, horaire: "09:00" });
    expect(rejeu.id).toBe(c.id);
    const s = await enregistrerObservation(U.eval, c.id, c.revision, COHERENT);
    expect(s.revision).toBeGreaterThan(c.revision);
    expect((await valider(c.id, s.revision)).statut).toBe("valide");
    expect(await lireObservation(U.eval, c.id)).toMatchObject({ statut: "valide", enseignant: "Fictif 220 Enseignant (FICT-T-220)", classe: "t22-A" });
  });
  it("lectures annexes : roles, affectations (ids), referentiel nomme", async () => {
    expect(await lireMesRoles(U.eval)).toEqual(["evaluateur"]);
    expect((await lireAffectationsObservables(U.eval))[0]).toMatchObject({ teacherId: teacher, classId: cls, matricule: "FICT-T-220" });
    expect((await lireReferentielObservation(U.eval, { code: VERSION })).version.code).toBe(VERSION);
  });
});

describe("frontiere : aucun objet Date ne traverse la couche d'acces", () => {
  it.each(["saisie_le", "maj_le"])("%s est une chaine ISO 8601 (lecture unitaire)", async (champ) => {
    const c = await nouvelle();
    const o = await lireObservation(U.eval, c.id);
    expect(typeof o[champ]).toBe("string");
    expect(new Date(o[champ]).toISOString()).toBe(o[champ]);
  });
  it("date_seance est une chaine AAAA-MM-JJ", async () => {
    const c = await nouvelle();
    expect((await lireObservation(U.eval, c.id)).date_seance).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("valide_le : chaine ISO apres validation, null avant", async () => {
    const c = await nouvelle();
    expect((await lireObservation(U.eval, c.id)).valide_le).toBeNull();
    const s = await enregistrerObservation(U.eval, c.id, c.revision, COHERENT);
    await valider(c.id, s.revision);
    expect(typeof (await lireObservation(U.eval, c.id)).valide_le).toBe("string");
  });
  it("la liste normalise aussi", async () => {
    const l = await listerObservations(U.eval);
    expect(l.length).toBeGreaterThan(0);
    expect(l.filter((o) => typeof o.maj_le !== "string").length).toBe(0);
  });
});

describe("erreurs de la base traduites en causes typees", () => {
  it("revision perimee -> conflit ; cle hors liste blanche -> invalide ; modification apres validation -> etat", async () => {
    const c = await nouvelle();
    const s = await enregistrerObservation(U.eval, c.id, c.revision, { effectif_present: 30 });
    expect(await cause(enregistrerObservation(U.eval, c.id, c.revision, { effectif_present: 31 }))).toBe("conflit");
    expect(await cause(enregistrerObservation(U.eval, c.id, s.revision, { statut: "valide" }))).toBe("invalide");
    const p = await nouvelle();
    const sp = await enregistrerObservation(U.eval, p.id, p.revision, COHERENT);
    const v = await valider(p.id, sp.revision);
    expect(await cause(enregistrerObservation(U.eval, p.id, v.revision, { effectif_present: 1 }))).toBe("etat");
  });
  it("revision perimee = code EV001 PROPRE ; 40001 (echec de serialisation PostgreSQL, rejeu silencieux) n'est PAS traduit en conflit", async () => {
    const c = await nouvelle();
    await enregistrerObservation(U.eval, c.id, c.revision, { effectif_present: 30 });
    const e = await enregistrerObservation(U.eval, c.id, c.revision, { effectif_present: 31 }).catch((x) => x);
    expect(e).toMatchObject({ cause: "conflit", codePg: "EV001" });
    const serialisation = Object.assign(new Error("could not serialize access"), { code: "40001" });
    expect(() => traduireErreurPg(serialisation)).toThrow(serialisation); // relancee telle quelle : jamais ErreurObservation
    try { traduireErreurPg(serialisation); } catch (x) { expect(x).not.toBeInstanceOf(ErreurObservation); }
  });
  it("lecture du referentiel par l'IDENTIFIANT de version (la cle) ; code ET identifiant ensemble : refuse", async () => {
    const c = await nouvelle();
    const o = await lireObservation(U.eval, c.id);
    expect((await lireReferentielObservation(U.eval, { versionId: o.referentiel_version_id })).version.code).toBe(VERSION);
    await expect(lireReferentielObservation(U.eval, { code: VERSION, versionId: o.referentiel_version_id })).rejects.toMatchObject({ code: "22023" });
    await expect(lireReferentielObservation(U.eval, { versionId: crypto.randomUUID() })).rejects.toMatchObject({ code: "P0002" });
  });
  it("un autre evaluateur ne la voit pas et ne la modifie pas", async () => {
    const c = await nouvelle();
    expect(await lireObservation(U.autre, c.id)).toBeNull();
    expect(await cause(enregistrerObservation(U.autre, c.id, c.revision, { effectif_present: 5 }))).not.toBe("OK");
  });
  it("la liste est restreinte par la vue : auteur et direction du perimetre voient, un autre evaluateur non", async () => {
    const c = await nouvelle();
    expect((await listerObservations(U.eval)).map((o) => o.id)).toContain(c.id);
    expect((await listerObservations(U.dir)).map((o) => o.id)).toContain(c.id);
    expect((await listerObservations(U.autre)).map((o) => o.id)).not.toContain(c.id);
  });
});

describe("reouverture", () => {
  it("demande motivee par l'auteur ; decision par un AUTRE utilisateur habilite, jamais l'auteur", async () => {
    const c = await nouvelle();
    const s = await enregistrerObservation(U.eval, c.id, c.revision, COHERENT);
    await valider(c.id, s.revision);
    expect((await demanderReouverture(U.eval, c.id, "erreur de saisie sur les engages")).demande).toBe(true);
    expect((await lireObservation(U.dir, c.id)).reouverture_demandee).toBe(true);
    expect(await cause(deciderReouverture(U.eval, c.id, true, null))).not.toBe("OK");
    expect(await deciderReouverture(U.dir, c.id, true, "ok")).toMatchObject({ statut: "brouillon", autorise: true });
  });
});
