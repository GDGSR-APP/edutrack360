/*
 * Demande explicite du directeur de projet (2026-11-27), en branchant
 * loadStudentAverage dans runSchoolYearReload : verifie que le
 * rechargement complet reste idempotent pour les DEUX natures de
 * moyenne, par deux executions successives du run COMPLET (notes +
 * moyennes ensemble, pas les fonctions de chargement appelees a la
 * main) donnant le meme resultat. Verifie aussi le nettoyage des lignes
 * obsoletes (finish_school_year_reload) pour average_kind='general',
 * exactement comme pour les notes.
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
const SCHOOL_YEAR = "ETLAVGIDEM-2025-2026";
const STUDENT_CODE = "eeeeeeee-0000-0000-0000-000000000001";

beforeAll(async () => {
  superuser = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await superuser.connect();
  etlLoaderRole = new Client({ connectionString: process.env.ETL_LOADER_DATABASE_URL });
  await etlLoaderRole.connect();

  const unit = await superuser.query(
    `INSERT INTO units (code, name) VALUES ('ETLAVGIDEM-UNIT', 'Etl Average Idempotency Unit') RETURNING id`
  );
  unitId = unit.rows[0].id;
  const level = await superuser.query(
    `INSERT INTO levels (code, name) VALUES ('ETLAVGIDEM-L1', 'Etl Average Idempotency Niveau') RETURNING id`
  );
  levelId = level.rows[0].id;
  const subject = await superuser.query(
    `INSERT INTO subjects (code, name) VALUES ('ETLAVGIDEM-S1', 'Etl Average Idempotency Matiere') RETURNING id`
  );
  subjectId = subject.rows[0].id;
  await superuser.query(
    `INSERT INTO periods (unit_id, code, label) VALUES ($1, 'ETLAVGIDEM-P1', 'Etl Average Idempotency Periode')`,
    [unitId]
  );
  await superuser.query(
    `INSERT INTO source_unit_mappings (source_unit_code, unit_id) VALUES ('SRC-ETLAVGIDEM', $1)`,
    [unitId]
  );
});

afterAll(async () => {
  await superuser.query(`DELETE FROM student_averages WHERE unit_id = $1`, [unitId]);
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
  async query() {
    return { rows: [{ student_code: STUDENT_CODE }] };
  },
};

function gradeRow(gradeValue) {
  return {
    codeMassar: "peu importe - identityPseudonym ignore cette valeur",
    schoolYear: SCHOOL_YEAR,
    sourceUnitCode: "SRC-ETLAVGIDEM",
    levelCode: "ETLAVGIDEM-L1",
    className: "Etl Average Idempotency Classe",
    subjectCode: "ETLAVGIDEM-S1",
    periodCode: "ETLAVGIDEM-P1",
    gradeValue,
    gradeScale: 20,
    sourceRowVersion: null,
    sourceUpdatedAt: null,
  };
}

function averageRow(averageValue) {
  return {
    codeMassar: "peu importe - identityPseudonym ignore cette valeur",
    schoolYear: SCHOOL_YEAR,
    sourceUnitCode: "SRC-ETLAVGIDEM",
    levelCode: "ETLAVGIDEM-L1",
    className: "Etl Average Idempotency Classe",
    periodCode: "ETLAVGIDEM-P1",
    averageValue,
    passThreshold: null,
  };
}

describe("Idempotence du rechargement complet pour les deux natures (notes + moyennes generales)", () => {
  it("charger deux fois le MEME run complet (notes + moyennes) ne duplique rien, dans aucune des deux tables", async () => {
    const run1 = await runSchoolYearReload(
      { loader: etlLoaderRole, pseudonym: identityPseudonym },
      SCHOOL_YEAR,
      [gradeRow(10)],
      [averageRow(13)]
    );
    expect(run1.status).toBe("success");

    let grades = await superuser.query(`SELECT grade_value FROM grades WHERE unit_id = $1`, [unitId]);
    let averages = await superuser.query(
      `SELECT average_value, average_kind, subject_id FROM student_averages WHERE unit_id = $1`,
      [unitId]
    );
    expect(grades.rows).toHaveLength(1);
    expect(averages.rows).toHaveLength(1);
    expect(averages.rows[0].average_kind).toBe("general");
    expect(averages.rows[0].subject_id).toBeNull();

    // Run 2 : memes lignes, valeurs differentes (comme un vrai
    // rechargement du meme jour source) - toujours UNE seule ligne
    // chacune, mises a jour, jamais dupliquees.
    const run2 = await runSchoolYearReload(
      { loader: etlLoaderRole, pseudonym: identityPseudonym },
      SCHOOL_YEAR,
      [gradeRow(15)],
      [averageRow(16)]
    );
    expect(run2.status).toBe("success");

    grades = await superuser.query(`SELECT grade_value FROM grades WHERE unit_id = $1`, [unitId]);
    averages = await superuser.query(`SELECT average_value FROM student_averages WHERE unit_id = $1`, [
      unitId,
    ]);
    expect(grades.rows).toHaveLength(1);
    expect(Number(grades.rows[0].grade_value)).toBe(15);
    expect(averages.rows).toHaveLength(1);
    expect(Number(averages.rows[0].average_value)).toBe(16);
  });

  it("une moyenne generale disparue de la source est retiree par le run suivant (finish_school_year_reload), exactement comme une note", async () => {
    // Run 3 : plus de moyenne generale dans la source pour cette annee -
    // seulement la note.
    const run3 = await runSchoolYearReload(
      { loader: etlLoaderRole, pseudonym: identityPseudonym },
      SCHOOL_YEAR,
      [gradeRow(17)],
      []
    );
    expect(run3.status).toBe("success");

    const grades = await superuser.query(`SELECT grade_value FROM grades WHERE unit_id = $1`, [unitId]);
    const averages = await superuser.query(`SELECT 1 FROM student_averages WHERE unit_id = $1`, [unitId]);
    expect(grades.rows).toHaveLength(1);
    expect(Number(grades.rows[0].grade_value)).toBe(17);
    expect(averages.rows, "la moyenne generale obsolete doit avoir ete supprimee par finish_school_year_reload").toEqual(
      []
    );
  });
});
