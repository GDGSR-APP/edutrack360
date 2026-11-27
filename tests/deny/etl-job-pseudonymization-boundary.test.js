/*
 * Exigence 1 du directeur de projet (2026-11-26) : la frontiere de
 * pseudonymisation (src/etl/pseudonymize.ts) est le seul composant qui
 * voit a la fois code_massar et student_code. Rien de ce qui en sort
 * vers la base applicative ne doit jamais porter code_massar - ni dans
 * les donnees, ni dans les journaux, ni dans un message d'erreur. Ce
 * fichier etend le balayage de sentinelle
 * (tests/deny/sentinel-code-massar-sweep.test.js) pour couvrir le
 * chemin REEL du job (src/etl/run.ts), pas seulement un appel manuel
 * aux fonctions SQL.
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

import { resolveStudentCode } from "../../src/etl/pseudonymize.ts";
import { runSchoolYearReload } from "../../src/etl/run.ts";

const SENTINEL_CODE_MASSAR = "MASSAR-SENTINEL-ETLJOB-0001";

let superuser;
let pseudonymRole;
let etlLoaderRole;
let unitId, levelId, subjectId;

beforeAll(async () => {
  superuser = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await superuser.connect();
  etlLoaderRole = new Client({ connectionString: process.env.ETL_LOADER_DATABASE_URL });
  await etlLoaderRole.connect();
  pseudonymRole = new Client({ connectionString: process.env.PSEUDONYM_MAPPING_STORE_URL });
  await pseudonymRole.connect();

  const unit = await superuser.query(
    `INSERT INTO units (code, name) VALUES ('ETLJOB-UNIT', 'Etl Job Unit') RETURNING id`
  );
  unitId = unit.rows[0].id;
  const level = await superuser.query(
    `INSERT INTO levels (code, name) VALUES ('ETLJOB-L1', 'Etl Job Niveau') RETURNING id`
  );
  levelId = level.rows[0].id;
  const subject = await superuser.query(
    `INSERT INTO subjects (code, name) VALUES ('ETLJOB-S1', 'Etl Job Matiere') RETURNING id`
  );
  subjectId = subject.rows[0].id;
  await superuser.query(
    `INSERT INTO periods (unit_id, code, label) VALUES ($1, 'ETLJOB-P1', 'Etl Job Periode')`,
    [unitId]
  );
  await superuser.query(
    `INSERT INTO source_unit_mappings (source_unit_code, unit_id) VALUES ('SRC-ETLJOB', $1)`,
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
  await pseudonymRole.query(`DELETE FROM student_code_mapping WHERE code_massar = $1`, [
    SENTINEL_CODE_MASSAR,
  ]);
  await etlLoaderRole.end();
  await pseudonymRole.end();
  await superuser.end();
});

describe("Frontiere de pseudonymisation - erreur rattrapee ne reexpose jamais la valeur d'origine", () => {
  it("resolveStudentCode rejette avec un message generique, jamais le code_massar ni l'erreur Postgres d'origine", async () => {
    const failingClient = {
      async query() {
        // Simule une vraie erreur Postgres qui citerait la valeur en
        // cause (ex. contrainte de type) - resolveStudentCode doit
        // l'avaler entierement, jamais la relancer telle quelle.
        throw new Error(`simulated failure referencing ${SENTINEL_CODE_MASSAR}`);
      },
    };

    await expect(resolveStudentCode(failingClient, SENTINEL_CODE_MASSAR)).rejects.toThrow(
      /store de pseudonymisation/i
    );

    try {
      await resolveStudentCode(failingClient, SENTINEL_CODE_MASSAR);
      throw new Error("aurait du echouer");
    } catch (error) {
      expect(error.message).not.toContain(SENTINEL_CODE_MASSAR);
    }
  });
});

describe("Job ETL reel - balayage de sentinelle via src/etl/run.ts", () => {
  it("la sentinelle n'apparait ni dans les tables applicatives, ni dans les journaux du job, meme en cas de run reussi", async () => {
    const logs = [];
    const logger = {
      info(message, fields) {
        logs.push(JSON.stringify({ message, ...fields }));
      },
      error(message, fields) {
        logs.push(JSON.stringify({ message, ...fields }));
      },
    };

    const result = await runSchoolYearReload(
      { loader: etlLoaderRole, pseudonym: pseudonymRole },
      "2025-2026",
      [
        {
          codeMassar: SENTINEL_CODE_MASSAR,
          schoolYear: "2025-2026",
          sourceUnitCode: "SRC-ETLJOB",
          levelCode: "ETLJOB-L1",
          className: "Etl Job Classe",
          subjectCode: "ETLJOB-S1",
          periodCode: "ETLJOB-P1",
          gradeValue: 12,
          gradeScale: 20,
          sourceRowVersion: null,
          sourceUpdatedAt: null,
        },
      ],
      [],
      logger
    );

    expect(result.status).toBe("success");

    // 1. Jamais dans les journaux du job.
    const joinedLogs = logs.join("\n");
    expect(joinedLogs).not.toContain(SENTINEL_CODE_MASSAR);

    // 2. Jamais dans aucune colonne texte de la base applicative -
    // meme balayage que le controle existant, decouvert depuis le
    // catalogue, pas une liste ecrite a la main.
    const textColumns = await superuser.query(`
      SELECT c.table_name, c.column_name
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = 'public'
        AND t.table_type = 'BASE TABLE'
        AND c.data_type IN ('text', 'character varying', 'character')
    `);
    const hits = [];
    for (const { table_name, column_name } of textColumns.rows) {
      const { rows } = await superuser.query(
        `SELECT 1 FROM ${table_name} WHERE ${column_name} = $1 LIMIT 1`,
        [SENTINEL_CODE_MASSAR]
      );
      if (rows.length > 0) hits.push(`${table_name}.${column_name}`);
    }
    expect(hits).toEqual([]);

    // Preuve que le run a reellement charge quelque chose (student_code
    // different de la sentinelle, qui n'est jamais calculable depuis elle).
    const loaded = await superuser.query(
      `SELECT student_code FROM grades WHERE unit_id = $1`,
      [unitId]
    );
    expect(loaded.rows).toHaveLength(1);
    expect(loaded.rows[0].student_code).not.toBe(SENTINEL_CODE_MASSAR);
  });

  it("la sentinelle n'apparait pas non plus dans les journaux quand le run echoue (store de pseudonymisation injoignable a mi-chemin)", async () => {
    const logs = [];
    const logger = {
      info(message, fields) {
        logs.push(JSON.stringify({ message, ...fields }));
      },
      error(message, fields) {
        logs.push(JSON.stringify({ message, ...fields }));
      },
    };

    const brokenPseudonym = {
      async query() {
        throw new Error(`connexion perdue en cherchant ${SENTINEL_CODE_MASSAR}`);
      },
    };

    const result = await runSchoolYearReload(
      { loader: etlLoaderRole, pseudonym: brokenPseudonym },
      "2025-2026",
      [
        {
          codeMassar: SENTINEL_CODE_MASSAR,
          schoolYear: "2025-2026",
          sourceUnitCode: "SRC-ETLJOB",
          levelCode: "ETLJOB-L1",
          className: "Etl Job Classe Echec",
          subjectCode: "ETLJOB-S1",
          periodCode: "ETLJOB-P1",
          gradeValue: 9,
          gradeScale: 20,
          sourceRowVersion: null,
          sourceUpdatedAt: null,
        },
      ],
      [],
      logger
    );

    expect(result.status).toBe("failed");
    expect(logs.join("\n")).not.toContain(SENTINEL_CODE_MASSAR);

    await superuser.query(`DELETE FROM etl_load_runs WHERE id = $1`, [result.runId]);
  });
});
