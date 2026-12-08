/*
 * Migration 27 : annoter le journal d'une observation. « On ne reecrit pas un journal, on y ajoute » : un fait consigne apres coup
 * (origine reelle d'une fiche) est un NOUVEL evenement ; l'historique existant, immuable, n'est ni modifie ni supprime.
 * Aucun test existant pour annotate_observation (le journal immuable lui-meme est teste dans observations.test.js).
 * Consigne du directeur de projet : « Ajoute un evenement d'audit consignant son origine reelle [...]. On ne reecrit pas un
 * journal, on y ajoute. » Donnees FICTIVES (comptes t27-*).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import { readFileSync } from "node:fs";
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });

const VERSION = "TEST-ANNOT-27-" + Date.now();
let su, proprio, app;
let acteur, obs;
const code = async (p) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return e.code ?? e.message;
  }
};
const annoter = (c, id, a, motif, details = null) => c.query("SELECT annotate_observation($1, $2, $3, $4::jsonb) AS r", [id, a, motif, details === null ? null : JSON.stringify(details)]);

beforeAll(async () => {
  su = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  proprio = new Client({ connectionString: process.env.SCHEMA_OWNER_DATABASE_URL });
  app = new Client({ connectionString: process.env.APP_ROLE_DATABASE_URL });
  await Promise.all([su.connect(), proprio.connect(), app.connect()]);
  // une fiche minimale, fabriquee hors gardes (superutilisateur) : seul le journal est en jeu ici
  await su.query("BEGIN");
  await su.query("SET LOCAL session_replication_role = replica");
  acteur = (await su.query("INSERT INTO users (google_subject, email) VALUES ('t27-acteur', 'acteur@t27.test') RETURNING id")).rows[0].id;
  const unit = (await su.query("INSERT INTO units (code, name) VALUES ('T27-UNIT', 'x (test 27)') RETURNING id")).rows[0].id;
  const lvl = (await su.query("INSERT INTO levels (code, name) VALUES ('T27-L', 'x (test 27)') RETURNING id")).rows[0].id;
  const cls = (await su.query("INSERT INTO classes (unit_id, level_id, name) VALUES ($1,$2,'t27') RETURNING id", [unit, lvl])).rows[0].id;
  const t = (await su.query("INSERT INTO teachers (matricule, nom, prenom) VALUES ('FICT-T-270', 'Fictif', 'x') RETURNING id")).rows[0].id;
  const doc = JSON.parse(readFileSync("docs/referentiel/referentiel-gdgsr-v1.json", "utf8"));
  doc.version.code = VERSION;
  await su.query("SELECT publish_observation_referentiel($1::jsonb)", [JSON.stringify(doc)]);
  obs = crypto.randomUUID();
  await su.query(
    `INSERT INTO observations (id, evaluateur_id, unit_id, class_id, teacher_id, discipline, mode, referentiel_version_id, date_seance, horaire)
     VALUES ($1, $2, $3, $4, $5, 'Francais', 'direct', (SELECT id FROM observation_referentiel_versions WHERE code = '${VERSION}'), '2026-12-01', '09:00')`,
    [obs, acteur, unit, cls, t]
  );
  await su.query("INSERT INTO observation_evenements (observation_id, type, acteur_id) VALUES ($1, 'creation', $2)", [obs, acteur]);
  await su.query("COMMIT");
});
afterAll(async () => {
  await su.query("BEGIN");
  await su.query("SET LOCAL session_replication_role = replica");
  await su.query("DELETE FROM observation_evenements WHERE observation_id = $1", [obs]);
  await su.query("DELETE FROM observations WHERE id = $1", [obs]);
  await su.query("DELETE FROM classes WHERE name = 't27'");
  await su.query("DELETE FROM observation_referentiel_versions WHERE code = $1", [VERSION]);
  await su.query("DELETE FROM units WHERE code = 'T27-UNIT'");
  await su.query("DELETE FROM levels WHERE code = 'T27-L'");
  await su.query("DELETE FROM teachers WHERE matricule = 'FICT-T-270'");
  await su.query("DELETE FROM users WHERE google_subject = 't27-acteur'");
  await su.query("COMMIT");
  await Promise.all([su.end(), proprio.end(), app.end()]);
});

describe("catalogue", () => {
  it("la fonction appartient a app_functions_owner", async () => {
    const { rows } = await su.query("SELECT pg_get_userbyid(proowner) AS o FROM pg_proc WHERE proname = 'annotate_observation'");
    expect(rows).toEqual([{ o: "app_functions_owner" }]);
  });
  it("seul edutrack_schema_owner peut l'executer : ni app_role ni PUBLIC", async () => {
    const { rows } = await su.query(
      `SELECT has_function_privilege('edutrack_schema_owner', oid, 'EXECUTE') AS proprio, has_function_privilege('app_role', oid, 'EXECUTE') AS app,
              proacl::text AS acl FROM pg_proc WHERE proname = 'annotate_observation'`
    );
    expect(rows[0].proprio).toBe(true);
    expect(rows[0].app).toBe(false);
    expect(rows[0].acl).not.toMatch(/(^|[{,])=X\//);
  });
});

describe("l'annotation s'AJOUTE, l'historique n'est pas touche", () => {
  const r = {};
  beforeAll(async () => {
    r.avant = (await su.query("SELECT id, type, acteur_id, motif, details, cree_le FROM observation_evenements WHERE observation_id = $1 ORDER BY seq", [obs])).rows;
    r.id = (await annoter(proprio, obs, acteur, "Origine reelle : creee par un agent sous l'identite du directeur de projet", { origine: "agent", date: "2026-12-08" })).rows[0].r;
    r.apres = (await su.query("SELECT id, type, acteur_id, motif, details, cree_le FROM observation_evenements WHERE observation_id = $1 ORDER BY seq", [obs])).rows;
  });
  it("un evenement de plus", () => expect(r.apres).toHaveLength(r.avant.length + 1));
  it("les evenements anterieurs sont identiques, champ pour champ", () => expect(r.apres.slice(0, r.avant.length)).toEqual(r.avant));
  it("le nouvel evenement est une annotation, avec son acteur, son motif et ses details", () => {
    expect(r.apres.at(-1)).toMatchObject({
      id: r.id, type: "annotation", acteur_id: acteur, motif: "Origine reelle : creee par un agent sous l'identite du directeur de projet", details: { origine: "agent", date: "2026-12-08" },
    });
  });
  it("il est posterieur a la creation (date du jour de l'ajout, pas antidatee)", () => {
    expect(new Date(r.apres.at(-1).cree_le).getTime()).toBeGreaterThan(new Date(r.avant[0].cree_le).getTime());
  });
  it("la fiche elle-meme n'a pas change (revision, statut)", async () => {
    const { rows } = await su.query("SELECT revision, statut FROM observations WHERE id = $1", [obs]);
    expect(rows[0]).toMatchObject({ statut: "brouillon" });
  });
  it("le journal reste immuable : on ne modifie pas l'annotation", async () => {
    expect(await code(su.query("UPDATE observation_evenements SET motif = 'autre' WHERE id = $1", [r.id]))).not.toBe("OK");
  });
  it("ni ne la supprime", async () => {
    expect(await code(su.query("DELETE FROM observation_evenements WHERE id = $1", [r.id]))).not.toBe("OK");
  });
});

describe("refus", () => {
  it.each([["null", null], ["vide", ""], ["espaces", "   "]])("motif %s : refuse (22023)", async (_n, motif) => {
    expect(await code(annoter(proprio, obs, acteur, motif))).toBe("22023");
  });
  it("sans acteur : refuse (22023)", async () => expect(await code(annoter(proprio, obs, null, "motif"))).toBe("22023"));
  it("observation inconnue : refuse par la cle etrangere (23503)", async () => expect(await code(annoter(proprio, crypto.randomUUID(), acteur, "motif"))).toBe("23503"));
  it("acteur inconnu : refuse par la cle etrangere (23503)", async () => expect(await code(annoter(proprio, obs, crypto.randomUUID(), "motif"))).toBe("23503"));
  it("le role applicatif ne peut pas annoter (42501)", async () => expect(await code(annoter(app, obs, acteur, "motif"))).toBe("42501"));
  it("un type d'evenement hors liste reste refuse par la contrainte (23514)", async () => {
    expect(await code(su.query("INSERT INTO observation_evenements (observation_id, type, acteur_id) VALUES ($1, 'correction', $2)", [obs, acteur]))).toBe("23514");
  });
});
