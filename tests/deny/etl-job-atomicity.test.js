/*
 * Exigence 2 du directeur de projet (2026-11-26) : un rechargement
 * partiel ne doit jamais laisser la base applicative dans un etat ou
 * une unite a ses nouvelles donnees et une autre les anciennes. Garanti
 * par src/etl/run.ts : tout le chargement d'un run tient dans UNE SEULE
 * transaction Postgres (BEGIN...COMMIT), jamais commit colonne par
 * colonne. Prouve ICI par une interruption REELLE, pas simulee en
 * surface - deux scenarios : une erreur rattrapee par le job (ROLLBACK
 * explicite) et une connexion brutalement coupee (ROLLBACK implicite de
 * Postgres, sans aucun code applicatif pour le declencher).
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
import { startSchoolYearReload, loadGrade } from "../../src/etl/loader.ts";

let superuser;
let unitId, levelId, subjectId;
const STUDENT_A = "aaaaaaaa-0000-0000-0000-000000000001";
const STUDENT_B = "bbbbbbbb-0000-0000-0000-000000000002";

beforeAll(async () => {
  superuser = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await superuser.connect();

  const unit = await superuser.query(
    `INSERT INTO units (code, name) VALUES ('ETLATOM-UNIT', 'Etl Atomicity Unit') RETURNING id`
  );
  unitId = unit.rows[0].id;
  const level = await superuser.query(
    `INSERT INTO levels (code, name) VALUES ('ETLATOM-L1', 'Etl Atomicity Niveau') RETURNING id`
  );
  levelId = level.rows[0].id;
  const subject = await superuser.query(
    `INSERT INTO subjects (code, name) VALUES ('ETLATOM-S1', 'Etl Atomicity Matiere') RETURNING id`
  );
  subjectId = subject.rows[0].id;
  await superuser.query(
    `INSERT INTO periods (unit_id, code, label) VALUES ($1, 'ETLATOM-P1', 'Etl Atomicity Periode')`,
    [unitId]
  );
  await superuser.query(
    `INSERT INTO source_unit_mappings (source_unit_code, unit_id) VALUES ('SRC-ETLATOM', $1)`,
    [unitId]
  );
});

afterAll(async () => {
  await superuser.query(`DELETE FROM grades WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM etl_load_runs`);
  await superuser.query(`DELETE FROM classes WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM source_unit_mappings WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM periods WHERE unit_id = $1`, [unitId]);
  await superuser.query(`DELETE FROM subjects WHERE id = $1`, [subjectId]);
  await superuser.query(`DELETE FROM levels WHERE id = $1`, [levelId]);
  await superuser.query(`DELETE FROM units WHERE id = $1`, [unitId]);
  await superuser.end();
});

const identityPseudonym = {
  // Pas de vrai store ici : le studentCode est deja connu/fixe pour ce
  // test (A/B), get_or_create_student_code n'est pas le sujet teste ici.
  async query(_text, params) {
    return { rows: [{ student_code: params[0] === "A" ? STUDENT_A : STUDENT_B }] };
  },
};

function gradeRow(codeForPseudonym, gradeValue, levelCode = "ETLATOM-L1") {
  return {
    codeMassar: codeForPseudonym,
    schoolYear: "2025-2026",
    sourceUnitCode: "SRC-ETLATOM",
    levelCode,
    className: "Etl Atomicity Classe",
    subjectCode: "ETLATOM-S1",
    periodCode: "ETLATOM-P1",
    gradeValue,
    gradeScale: 20,
    sourceRowVersion: null,
    sourceUpdatedAt: null,
  };
}

describe("Atomicite - erreur rattrapee en cours de run (exigence 2)", () => {
  it("un run reussi charge les deux eleves ; un run qui echoue en cours de route (second eleve invalide) n'en modifie aucun", async () => {
    const etlLoaderRole = new Client({ connectionString: process.env.ETL_LOADER_DATABASE_URL });
    await etlLoaderRole.connect();
    try {
      const run1 = await runSchoolYearReload(
        { loader: etlLoaderRole, pseudonym: identityPseudonym },
        "2025-2026",
        [gradeRow("A", 10), gradeRow("B", 11)]
      );
      expect(run1.status).toBe("success");

      let rows = await superuser.query(
        `SELECT student_code, grade_value FROM grades WHERE unit_id = $1 ORDER BY student_code`,
        [unitId]
      );
      expect(rows.rows.map((r) => Number(r.grade_value))).toEqual([10, 11]);

      // Run 2 : A recoit une nouvelle valeur valide, B recoit un niveau
      // INCONNU - RAISE EXCEPTION reelle dans load_grade, pas simulee.
      const run2 = await runSchoolYearReload(
        { loader: etlLoaderRole, pseudonym: identityPseudonym },
        "2025-2026",
        [gradeRow("A", 99), gradeRow("B", 88, "NIVEAU-INCONNU-ATOMICITE")]
      );
      expect(run2.status).toBe("failed");

      // La transaction entiere doit avoir ete annulee - A n'a PAS sa
      // nouvelle valeur (99) non plus, meme si son UPDATE a ete execute
      // AVANT que B ne fasse echouer le run.
      rows = await superuser.query(
        `SELECT student_code, grade_value FROM grades WHERE unit_id = $1 ORDER BY student_code`,
        [unitId]
      );
      expect(rows.rows.map((r) => Number(r.grade_value))).toEqual([10, 11]);

      const runRow = await superuser.query(`SELECT status FROM etl_load_runs WHERE id = $1`, [
        run2.runId,
      ]);
      expect(runRow.rows[0].status).toBe("failed");
    } finally {
      await etlLoaderRole.end();
    }
  });
});

describe("Atomicite - connexion coupee brutalement, sans aucun code de rattrapage (exigence 2)", () => {
  it("une transaction jamais commitee ne laisse AUCUNE trace, meme si la connexion est tuee avant tout ROLLBACK applicatif", async () => {
    const etlLoaderRole = new Client({ connectionString: process.env.ETL_LOADER_DATABASE_URL });
    // pg_terminate_backend emet un vrai evenement "error" sur le socket
    // (FATAL: terminating connection due to administrator command) -
    // attendu ICI puisque c'est exactement la coupure que ce test
    // provoque deliberement. Sans ce gestionnaire, Node le traiterait
    // comme une exception non rattrapee (trouvaille reelle, execution
    // locale).
    etlLoaderRole.on("error", () => {});
    await etlLoaderRole.connect();

    const runId = await startSchoolYearReload(etlLoaderRole, "2025-2026");
    await etlLoaderRole.query("BEGIN");
    await loadGrade(etlLoaderRole, {
      runId,
      schoolYear: "2025-2026",
      sourceUnitCode: "SRC-ETLATOM",
      levelCode: "ETLATOM-L1",
      className: "Etl Atomicity Classe Coupee",
      studentCode: "cccccccc-0000-0000-0000-000000000003",
      subjectCode: "ETLATOM-S1",
      periodCode: "ETLATOM-P1",
      gradeValue: 7,
      gradeScale: 20,
      sourceRowVersion: null,
      sourceUpdatedAt: null,
    });

    // Coupure brutale : pas de ROLLBACK, pas de COMMIT, pas de
    // fail_school_year_reload - exactement une perte de connexion reelle
    // au milieu d'un chargement.
    const backendPid = (await etlLoaderRole.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    await superuser.query(`SELECT pg_terminate_backend($1)`, [backendPid]);
    await etlLoaderRole.end().catch(() => {});

    // Reconnexion fraiche, independante - verifie ce que Postgres a
    // reellement fait, pas ce que le job PENSE avoir fait.
    const fresh = new Client({ connectionString: process.env.ETL_LOADER_DATABASE_URL });
    await fresh.connect();
    try {
      const graded = await superuser.query(
        `SELECT 1 FROM grades WHERE student_code = 'cccccccc-0000-0000-0000-000000000003'`
      );
      expect(graded.rows, "aucune ligne de la transaction coupee ne doit avoir ete commitee").toEqual(
        []
      );

      const runRow = await superuser.query(`SELECT status FROM etl_load_runs WHERE id = $1`, [runId]);
      expect(
        runRow.rows[0].status,
        "jamais 'success' - reste a 'running' puisqu'aucun code n'a pu le marquer 'failed'"
      ).toBe("running");
    } finally {
      await fresh.end();
      await superuser.query(`DELETE FROM etl_load_runs WHERE id = $1`, [runId]);
    }
  });
});
