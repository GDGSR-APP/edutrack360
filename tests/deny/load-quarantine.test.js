/*
 * Structure de chargement (Phase 7) : quarantaine des lignes sans unite
 * mappable, et rechargement complet idempotent (decision du directeur de
 * projet, 2026-11-26 - pas d'incremental, le volume le permet). Tests de
 * refus places AVANT les tests fonctionnels (app_role/PUBLIC ne doivent
 * jamais pouvoir appeler ou lire ces objets), comme pour les phases
 * precedentes.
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

let superuser;
let etlLoaderRole;
let appRole;
let unitId, levelId, subjectId;

beforeAll(async () => {
  superuser = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await superuser.connect();
  etlLoaderRole = new Client({ connectionString: process.env.ETL_LOADER_DATABASE_URL });
  await etlLoaderRole.connect();
  appRole = new Client({ connectionString: process.env.APP_ROLE_DATABASE_URL });
  await appRole.connect();

  const unit = await superuser.query(
    `INSERT INTO units (code, name) VALUES ('LQTEST', 'Quarantaine Test') RETURNING id`
  );
  unitId = unit.rows[0].id;
  const level = await superuser.query(
    `INSERT INTO levels (code, name) VALUES ('LQL1', 'Quarantaine Niveau 1') RETURNING id`
  );
  levelId = level.rows[0].id;
  const subject = await superuser.query(
    `INSERT INTO subjects (code, name) VALUES ('LQS1', 'Quarantaine Matiere 1') RETURNING id`
  );
  subjectId = subject.rows[0].id;
  await superuser.query(
    `INSERT INTO periods (unit_id, code, label) VALUES ($1, 'LQP1', 'Quarantaine Periode 1')`,
    [unitId]
  );
  await superuser.query(`INSERT INTO source_unit_mappings (source_unit_code, unit_id) VALUES ('SRC-LQ', $1)`, [
    unitId,
  ]);
});

afterAll(async () => {
  // Ordre impose par les cles etrangeres : grades/student_averages
  // referencent etl_load_runs (loaded_in_run_id) - les supprimer AVANT
  // les runs, jamais apres (trouvaille reelle, execution locale).
  await superuser.query(`DELETE FROM load_quarantine`);
  await superuser.query(`DELETE FROM grades WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM student_averages WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM etl_load_runs`);
  await superuser.query(`DELETE FROM classes WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM source_unit_mappings WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM periods WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM subjects WHERE id = $1`, [subjectId]);
  await superuser.query(`DELETE FROM levels WHERE id = $1`, [levelId]);
  await superuser.query(`DELETE FROM units WHERE id = $1`, [unitId]);
  await etlLoaderRole.end();
  await appRole.end();
  await superuser.end();
});

describe("Refus - perimetre des fonctions de chargement", () => {
  it("app_role ne peut pas appeler load_grade", async () => {
    await expect(
      appRole.query(
        `SELECT load_grade(gen_random_uuid(), '2025-2026', 'SRC-LQ', 'LQL1', 'C1', gen_random_uuid(), 'LQS1', 'LQP1', 10, 20, NULL, NULL)`
      )
    ).rejects.toThrow(/permission denied/i);
  });

  it("app_role ne peut pas lire load_quarantine ni source_unit_mappings directement", async () => {
    await expect(appRole.query("SELECT * FROM load_quarantine")).rejects.toThrow(/permission denied/i);
    await expect(appRole.query("SELECT * FROM source_unit_mappings")).rejects.toThrow(/permission denied/i);
  });

  it("PUBLIC n'a EXECUTE sur aucune des 5 fonctions de chargement", async () => {
    const { rows } = await superuser.query(`
      SELECT 1 FROM information_schema.routine_privileges
      WHERE grantee = 'PUBLIC'
        AND routine_name IN ('start_school_year_reload', 'load_grade', 'load_student_average', 'finish_school_year_reload', 'list_quarantine')
    `);
    expect(rows).toEqual([]);
  });
});

describe("Quarantaine - ligne sans unite mappable", () => {
  it("un code d'unite source inconnu part en quarantaine, jamais dans grades", async () => {
    const run = await etlLoaderRole.query(`SELECT start_school_year_reload('2025-2026') AS id`);
    const runId = run.rows[0].id;

    await etlLoaderRole.query(
      `SELECT load_grade($1, '2025-2026', 'SRC-INCONNU', 'LQL1', 'C1', $2, 'LQS1', 'LQP1', 10, 20, NULL, NULL)`,
      [runId, "11111111-1111-1111-1111-111111111111"]
    );

    const quarantine = await etlLoaderRole.query(`SELECT * FROM list_quarantine($1)`, [runId]);
    expect(quarantine.rows).toHaveLength(1);
    expect(quarantine.rows[0].reason).toBe("unit_not_mappable");
    expect(quarantine.rows[0].source_unit_code).toBe("SRC-INCONNU");
    // Jamais de code_massar ni d'equivalent - uniquement le code opaque deja pseudonymise.
    expect(quarantine.rows[0].student_code).toBe("11111111-1111-1111-1111-111111111111");

    const graded = await superuser.query(`SELECT 1 FROM grades WHERE loaded_in_run_id = $1`, [runId]);
    expect(graded.rows).toEqual([]);

    await superuser.query(`DELETE FROM load_quarantine WHERE run_id = $1`, [runId]);
    await superuser.query(`DELETE FROM etl_load_runs WHERE id = $1`, [runId]);
  });

  it("un niveau/matiere/periode inconnu echoue bruyamment (RAISE EXCEPTION), ce n'est pas mis en quarantaine", async () => {
    const run = await etlLoaderRole.query(`SELECT start_school_year_reload('2025-2026') AS id`);
    const runId = run.rows[0].id;

    await expect(
      etlLoaderRole.query(
        `SELECT load_grade($1, '2025-2026', 'SRC-LQ', 'NIVEAU-INCONNU', 'C1', gen_random_uuid(), 'LQS1', 'LQP1', 10, 20, NULL, NULL)`,
        [runId]
      )
    ).rejects.toThrow(/niveau inconnu/i);

    await superuser.query(`DELETE FROM etl_load_runs WHERE id = $1`, [runId]);
  });
});

describe("Chargement reel et rechargement complet idempotent", () => {
  it("charge une note quand l'unite est mappable, trouve-ou-cree la classe", async () => {
    const run = await etlLoaderRole.query(`SELECT start_school_year_reload('2025-2026') AS id`);
    const runId = run.rows[0].id;
    const studentCode = "22222222-2222-2222-2222-222222222222";

    await etlLoaderRole.query(
      `SELECT load_grade($1, '2025-2026', 'SRC-LQ', 'LQL1', 'C-Reelle', $2, 'LQS1', 'LQP1', 14.5, 20, 'v1', now())`,
      [runId, studentCode]
    );

    const { rows } = await superuser.query(
      `SELECT grade_value, school_year, loaded_in_run_id FROM grades WHERE student_code = $1`,
      [studentCode]
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].grade_value)).toBe(14.5);
    expect(rows[0].school_year).toBe("2025-2026");
    expect(rows[0].loaded_in_run_id).toBe(runId);

    await etlLoaderRole.query(`SELECT finish_school_year_reload($1)`, [runId]);
  });

  it("charger deux fois la meme ligne (deux runs successifs) ne la duplique jamais - UPSERT sur la cle naturelle", async () => {
    const studentCode = "33333333-3333-3333-3333-333333333333";

    const run1 = await etlLoaderRole.query(`SELECT start_school_year_reload('2025-2026') AS id`);
    await etlLoaderRole.query(
      `SELECT load_grade($1, '2025-2026', 'SRC-LQ', 'LQL1', 'C-Reload', $2, 'LQS1', 'LQP1', 10, 20, 'v1', now())`,
      [run1.rows[0].id, studentCode]
    );
    await etlLoaderRole.query(`SELECT finish_school_year_reload($1)`, [run1.rows[0].id]);

    const run2 = await etlLoaderRole.query(`SELECT start_school_year_reload('2025-2026') AS id`);
    await etlLoaderRole.query(
      `SELECT load_grade($1, '2025-2026', 'SRC-LQ', 'LQL1', 'C-Reload', $2, 'LQS1', 'LQP1', 11, 20, 'v2', now())`,
      [run2.rows[0].id, studentCode]
    );
    await etlLoaderRole.query(`SELECT finish_school_year_reload($1)`, [run2.rows[0].id]);

    const { rows } = await superuser.query(`SELECT grade_value FROM grades WHERE student_code = $1`, [
      studentCode,
    ]);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].grade_value)).toBe(11);
  });

  it("une ligne absente du run suivant (disparue de la source) est supprimee par finish_school_year_reload - pas seulement laissee obsolete", async () => {
    const studentA = "44444444-4444-4444-4444-444444444444";
    const studentB = "55555555-5555-5555-5555-555555555555";

    const run1 = await etlLoaderRole.query(`SELECT start_school_year_reload('2025-2026') AS id`);
    await etlLoaderRole.query(
      `SELECT load_grade($1, '2025-2026', 'SRC-LQ', 'LQL1', 'C-Stale', $2, 'LQS1', 'LQP1', 10, 20, NULL, NULL)`,
      [run1.rows[0].id, studentA]
    );
    await etlLoaderRole.query(
      `SELECT load_grade($1, '2025-2026', 'SRC-LQ', 'LQL1', 'C-Stale', $2, 'LQS1', 'LQP1', 10, 20, NULL, NULL)`,
      [run1.rows[0].id, studentB]
    );
    await etlLoaderRole.query(`SELECT finish_school_year_reload($1)`, [run1.rows[0].id]);

    let present = await superuser.query(
      `SELECT student_code FROM grades WHERE student_code IN ($1, $2)`,
      [studentA, studentB]
    );
    expect(present.rows).toHaveLength(2);

    // Run 2 : seul l'eleve A est encore dans la source - B a disparu.
    const run2 = await etlLoaderRole.query(`SELECT start_school_year_reload('2025-2026') AS id`);
    await etlLoaderRole.query(
      `SELECT load_grade($1, '2025-2026', 'SRC-LQ', 'LQL1', 'C-Stale', $2, 'LQS1', 'LQP1', 10, 20, NULL, NULL)`,
      [run2.rows[0].id, studentA]
    );
    await etlLoaderRole.query(`SELECT finish_school_year_reload($1)`, [run2.rows[0].id]);

    present = await superuser.query(`SELECT student_code FROM grades WHERE student_code IN ($1, $2)`, [
      studentA,
      studentB,
    ]);
    expect(present.rows.map((r) => r.student_code)).toEqual([studentA]);
  });
});
