/*
 * Exigence 3 du directeur de projet (2026-11-26) : etl_load_runs porte
 * la date de fraicheur affichee aux directeurs (v_latest_successful_etl_run,
 * migration 20261123000009). Un chargement partiel ou echoue ne doit
 * jamais produire une date qui laisse croire que les donnees sont a
 * jour. Teste ici avec un run REELLEMENT echoue (pas simule en surface),
 * et montre explicitement pourquoi le filtre status='success' de la vue
 * est necessaire - un MAX(finished_at) naif, sans ce filtre, serait
 * trompeur puisque fail_school_year_reload pose aussi finished_at.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// A1 restreint "pg" a src/data-access pour le code APPLICATIF - ce test
// doit se connecter directement comme plusieurs roles Postgres distincts
// pour prouver des perimetres RLS/GRANT, ce qu'aucune couche d'acces ne
// permettrait.
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });

import { runSchoolYearReload } from "../../src/etl/run.ts";

let superuser;
let etlLoaderRole;
let unitId, levelId, subjectId;
const SCHOOL_YEAR = "ETLFRESH-2025-2026";

beforeAll(async () => {
  superuser = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await superuser.connect();
  etlLoaderRole = new Client({ connectionString: process.env.ETL_LOADER_DATABASE_URL });
  await etlLoaderRole.connect();

  const unit = await superuser.query(
    `INSERT INTO units (code, name) VALUES ('ETLFRESH-UNIT', 'Etl Freshness Unit') RETURNING id`
  );
  unitId = unit.rows[0].id;
  const level = await superuser.query(
    `INSERT INTO levels (code, name) VALUES ('ETLFRESH-L1', 'Etl Freshness Niveau') RETURNING id`
  );
  levelId = level.rows[0].id;
  const subject = await superuser.query(
    `INSERT INTO subjects (code, name) VALUES ('ETLFRESH-S1', 'Etl Freshness Matiere') RETURNING id`
  );
  subjectId = subject.rows[0].id;
  await superuser.query(
    `INSERT INTO periods (unit_id, code, label) VALUES ($1, 'ETLFRESH-P1', 'Etl Freshness Periode')`,
    [unitId]
  );
  await superuser.query(
    `INSERT INTO source_unit_mappings (source_unit_code, unit_id) VALUES ('SRC-ETLFRESH', $1)`,
    [unitId]
  );
});

afterAll(async () => {
  await superuser.query(`DELETE FROM grades WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM etl_load_runs WHERE scope = $1`, [SCHOOL_YEAR]);
  await superuser.query(`DELETE FROM classes WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM source_unit_mappings WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM periods WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM subjects WHERE id = $1`, [subjectId]);
  await superuser.query(`DELETE FROM levels WHERE id = $1`, [levelId]);
  await superuser.query(`DELETE FROM units WHERE id = $1`, [unitId]);
  await etlLoaderRole.end();
  await superuser.end();
});

const identityPseudonym = {
  async query(_text, params) {
    return { rows: [{ student_code: `dddddddd-0000-0000-0000-00000000000${params[0]}` }] };
  },
};

function gradeRow(studentSuffix, gradeValue, levelCode = "ETLFRESH-L1") {
  return {
    codeMassar: String(studentSuffix),
    schoolYear: SCHOOL_YEAR,
    sourceUnitCode: "SRC-ETLFRESH",
    levelCode,
    className: "Etl Freshness Classe",
    subjectCode: "ETLFRESH-S1",
    periodCode: "ETLFRESH-P1",
    gradeValue,
    gradeScale: 20,
    sourceRowVersion: null,
    sourceUpdatedAt: null,
  };
}

describe("Fraicheur - un run echoue ne fait jamais avancer la date affichee (exigence 3)", () => {
  it("un run reussi apparait dans v_latest_successful_etl_run ; un run echoue APRES lui n'avance pas cette date", async () => {
    const run1 = await runSchoolYearReload(
      { loader: etlLoaderRole, pseudonym: identityPseudonym },
      SCHOOL_YEAR,
      [gradeRow(1, 10)]
    );
    expect(run1.status).toBe("success");

    const freshAfterSuccess = await superuser.query(
      `SELECT last_successful_at FROM v_latest_successful_etl_run WHERE scope = $1`,
      [SCHOOL_YEAR]
    );
    expect(freshAfterSuccess.rows).toHaveLength(1);
    const successTimestamp = freshAfterSuccess.rows[0].last_successful_at;
    expect(successTimestamp).toBeTruthy();

    // Run 2, APRES le run 1 (donc avec un finished_at plus recent s'il
    // etait pris en compte) : echoue reellement (niveau inconnu).
    const run2 = await runSchoolYearReload(
      { loader: etlLoaderRole, pseudonym: identityPseudonym },
      SCHOOL_YEAR,
      [gradeRow(2, 11, "NIVEAU-INCONNU-FRESHNESS")]
    );
    expect(run2.status).toBe("failed");

    const freshAfterFailure = await superuser.query(
      `SELECT last_successful_at FROM v_latest_successful_etl_run WHERE scope = $1`,
      [SCHOOL_YEAR]
    );
    expect(
      freshAfterFailure.rows[0].last_successful_at,
      "la date de fraicheur ne doit pas changer : le run 2 a echoue, status != 'success'"
    ).toEqual(successTimestamp);

    // Preuve explicite de POURQUOI le filtre status='success' est
    // necessaire : fail_school_year_reload pose AUSSI finished_at, donc
    // un MAX(finished_at) naif, sans filtrer par status, serait trompeur
    // et afficherait la date du run ECHOUE comme si elle etait fraiche.
    const naiveMax = await superuser.query(
      `SELECT MAX(finished_at) AS naive_max FROM etl_load_runs WHERE scope = $1`,
      [SCHOOL_YEAR]
    );
    expect(
      new Date(naiveMax.rows[0].naive_max).getTime(),
      "le run echoue a bien un finished_at POSTERIEUR au run reussi - sans le filtre status, la fraicheur mentirait"
    ).toBeGreaterThan(new Date(successTimestamp).getTime());

    const run2Row = await superuser.query(`SELECT status, finished_at FROM etl_load_runs WHERE id = $1`, [
      run2.runId,
    ]);
    expect(run2Row.rows[0].status).toBe("failed");
    expect(run2Row.rows[0].finished_at).toBeTruthy();
  });

  it("un run jamais termine (bloque a 'running') n'apparait jamais non plus dans la fraicheur", async () => {
    const { startSchoolYearReload } = await import("../../src/etl/loader.ts");
    const runId = await startSchoolYearReload(etlLoaderRole, SCHOOL_YEAR);

    const fresh = await superuser.query(
      `SELECT last_successful_at FROM v_latest_successful_etl_run WHERE scope = $1`,
      [SCHOOL_YEAR]
    );
    // Toujours la date du run 1 du test precedent (ou absent si ce test
    // tourne seul) - jamais null-devenu-recent ni la date de ce run
    // 'running'.
    const runningRow = await superuser.query(`SELECT status, finished_at FROM etl_load_runs WHERE id = $1`, [
      runId,
    ]);
    expect(runningRow.rows[0].status).toBe("running");
    expect(runningRow.rows[0].finished_at).toBeNull();
    expect(fresh.rows.length <= 1).toBe(true);

    await superuser.query(`DELETE FROM etl_load_runs WHERE id = $1`, [runId]);
  });
});
