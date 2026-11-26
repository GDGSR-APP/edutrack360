/*
 * Meme principe que A1 pour app_role, applique a etl_loader_role (Phase 7).
 * Il ne doit avoir AUCUN grant table direct, sur AUCUNE table - l'ecriture
 * passe exclusivement par les fonctions SECURITY DEFINER possedees par
 * etl_loader_owner (migration 20261126000015). Ce test echoue si un
 * grant table apparait un jour - preuve qu'une regression serait
 * detectee, pas une affirmation sur papier.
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

beforeAll(async () => {
  superuser = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await superuser.connect();
  etlLoaderRole = new Client({ connectionString: process.env.ETL_LOADER_DATABASE_URL });
  await etlLoaderRole.connect();
});

afterAll(async () => {
  await etlLoaderRole.end();
  await superuser.end();
});

describe("etl_loader_role - sans aucun grant table, uniquement EXECUTE sur les fonctions de chargement", () => {
  it("n'a aucun privilege sur aucune TABLE DE BASE du schema public", async () => {
    const { rows } = await superuser.query(`
      SELECT tp.table_name, tp.privilege_type
      FROM information_schema.table_privileges tp
      JOIN pg_class c ON c.relname = tp.table_name AND c.relnamespace = 'public'::regnamespace
      WHERE tp.grantee = 'etl_loader_role' AND tp.table_schema = 'public' AND c.relkind = 'r'
    `);
    expect(rows).toEqual([]);
  });

  it("echoue avec une erreur de permission, pas une liste vide, en SELECT direct sur grades", async () => {
    await expect(etlLoaderRole.query("SELECT * FROM grades")).rejects.toThrow(/permission denied/i);
  });

  it("echoue avec une erreur de permission en INSERT direct sur grades (pas de contournement par ecriture)", async () => {
    await expect(
      etlLoaderRole.query(
        "INSERT INTO grades (student_code, unit_id, class_id, subject_id, period_id, grade_value, grade_scale, school_year) VALUES (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 10, 20, '2025-2026')"
      )
    ).rejects.toThrow(/permission denied/i);
  });

  it("echoue avec une erreur de permission en SELECT direct sur source_unit_mappings/load_quarantine (meme ses propres donnees de travail)", async () => {
    await expect(etlLoaderRole.query("SELECT * FROM source_unit_mappings")).rejects.toThrow(
      /permission denied/i
    );
    await expect(etlLoaderRole.query("SELECT * FROM load_quarantine")).rejects.toThrow(
      /permission denied/i
    );
  });

  it("n'est membre d'aucun autre role (pas d'heritage de privilege)", async () => {
    const { rows } = await superuser.query(`
      SELECT r.rolname FROM pg_auth_members m
      JOIN pg_roles r ON r.oid = m.roleid
      JOIN pg_roles me ON me.oid = m.member
      WHERE me.rolname = 'etl_loader_role'
    `);
    expect(rows).toEqual([]);
  });
});
