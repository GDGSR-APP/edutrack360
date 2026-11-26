/*
 * Balayage de sentinelle (Phase 7) : ferme le controle en attente depuis
 * 003-grants.sql/004-post-check.sql (docs/phase0/controles-en-attente.md
 * jusqu'a l'ajout de ce fichier) - l'invariant que ce dossier NE PEUT PAS
 * garantir a lui seul : code_massar ne doit JAMAIS atteindre la base
 * applicative, sous aucune forme.
 *
 * Methode : faire transiter une valeur-sentinelle ressemblant a un vrai
 * code_massar par le SEUL chemin legitime qui touche a la fois le store
 * de pseudonymisation ET la base applicative (get_or_create_student_code
 * -> load_grade), puis balayer TOUTES les colonnes de type texte de
 * TOUTES les tables de base de la base applicative a la recherche de
 * cette valeur litterale. Zero occurrence attendue - pas une colonne par
 * colonne choisie a la main (une future table echapperait a une liste
 * ecrite d'avance), mais un balayage decouvert depuis le catalogue.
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

const SENTINEL_CODE_MASSAR = "MASSAR-SENTINEL-SWEEP-0001";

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
    `INSERT INTO units (code, name) VALUES ('SENTINEL-UNIT', 'Sentinel Unit') RETURNING id`
  );
  unitId = unit.rows[0].id;
  const level = await superuser.query(
    `INSERT INTO levels (code, name) VALUES ('SENTINEL-L1', 'Sentinel Niveau') RETURNING id`
  );
  levelId = level.rows[0].id;
  const subject = await superuser.query(
    `INSERT INTO subjects (code, name) VALUES ('SENTINEL-S1', 'Sentinel Matiere') RETURNING id`
  );
  subjectId = subject.rows[0].id;
  await superuser.query(`INSERT INTO periods (unit_id, code, label) VALUES ($1, 'SENTINEL-P1', 'Sentinel Periode')`, [
    unitId,
  ]);
  await superuser.query(
    `INSERT INTO source_unit_mappings (source_unit_code, unit_id) VALUES ('SRC-SENTINEL', $1)`,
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

describe("Balayage de sentinelle - code_massar ne peut pas atteindre la base applicative", () => {
  it("fait transiter une sentinelle par le seul chemin reel (store de pseudonymisation -> load_grade) puis ne la trouve dans AUCUNE colonne texte de la base applicative", async () => {
    const mapped = await pseudonymRole.query(`SELECT get_or_create_student_code($1) AS student_code`, [
      SENTINEL_CODE_MASSAR,
    ]);
    const studentCode = mapped.rows[0].student_code;
    expect(studentCode).toBeTruthy();
    // La sentinelle elle-meme ne doit pas RESSEMBLER a un uuid - sinon le
    // balayage ci-dessous serait vide par construction, pas par preuve.
    expect(studentCode).not.toBe(SENTINEL_CODE_MASSAR);

    const run = await etlLoaderRole.query(`SELECT start_school_year_reload('2025-2026') AS id`);
    await etlLoaderRole.query(
      `SELECT load_grade($1, '2025-2026', 'SRC-SENTINEL', 'SENTINEL-L1', 'Sentinel Classe', $2, 'SENTINEL-S1', 'SENTINEL-P1', 10, 20, NULL, NULL)`,
      [run.rows[0].id, studentCode]
    );
    await etlLoaderRole.query(`SELECT finish_school_year_reload($1)`, [run.rows[0].id]);

    // Preuve que le chemin a reellement ecrit quelque chose (sinon un
    // balayage vide ne prouverait rien).
    const written = await superuser.query(`SELECT 1 FROM grades WHERE student_code = $1`, [studentCode]);
    expect(written.rows).toHaveLength(1);

    // Decouverte depuis le catalogue : toutes les colonnes de type texte
    // de toutes les tables de BASE du schema public, pas une liste ecrite
    // a la main - une future table avec une colonne texte est couverte
    // automatiquement.
    const textColumns = await superuser.query(`
      SELECT c.table_name, c.column_name
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = 'public'
        AND t.table_type = 'BASE TABLE'
        AND c.data_type IN ('text', 'character varying', 'character')
    `);
    expect(textColumns.rows.length).toBeGreaterThan(0);

    const hits = [];
    for (const { table_name, column_name } of textColumns.rows) {
      const { rows } = await superuser.query(
        `SELECT 1 FROM ${table_name} WHERE ${column_name} = $1 LIMIT 1`,
        [SENTINEL_CODE_MASSAR]
      );
      if (rows.length > 0) {
        hits.push(`${table_name}.${column_name}`);
      }
    }
    expect(hits, "aucune colonne texte ne doit contenir la sentinelle code_massar").toEqual([]);
  });
});
