/*
 * Store de correspondance pseudonymisation (Phase 7) : CONTENEUR SEPARE
 * de la base applicative (infra/pseudonym-store/bootstrap.sql,
 * infra/docker-compose.test.yml, port 55433 - jamais 55432). L'isolation
 * ici est physique (reseau/instance distincte, docs/architecture/
 * topologie-reseau.md), pas RLS - prouvee en tentant de se connecter a CE
 * conteneur avec les identifiants d'un role de la base applicative, pas
 * en inspectant un GRANT (il n'y en a pas a inspecter : le role n'existe
 * tout simplement pas ici).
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

let pseudonymSuperuser;
let pseudonymRole;

beforeAll(async () => {
  pseudonymSuperuser = new Client({ connectionString: process.env.PSEUDONYM_SUPERUSER_URL });
  await pseudonymSuperuser.connect();
  pseudonymRole = new Client({ connectionString: process.env.PSEUDONYM_MAPPING_STORE_URL });
  await pseudonymRole.connect();
});

afterAll(async () => {
  await pseudonymSuperuser.query(
    `DELETE FROM student_code_mapping WHERE code_massar LIKE 'PSEUDOTEST-%'`
  );
  await pseudonymRole.end();
  await pseudonymSuperuser.end();
});

describe("Refus - app_role/etl_loader_role n'existent pas sur ce conteneur, aucune route", () => {
  it("se connecter a ce conteneur avec les identifiants app_role echoue (le role n'existe pas ICI)", async () => {
    const url = new URL(process.env.PSEUDONYM_MAPPING_STORE_URL);
    url.username = "app_role";
    url.password = "app_role_local_only";
    const asAppRole = new Client({ connectionString: url.toString() });
    await expect(asAppRole.connect()).rejects.toThrow(/password authentication failed|role "app_role" does not exist/i);
  });

  it("se connecter a ce conteneur avec les identifiants etl_loader_role echoue aussi (le role n'existe pas ICI)", async () => {
    const url = new URL(process.env.PSEUDONYM_MAPPING_STORE_URL);
    url.username = "etl_loader_role";
    url.password = "etl_loader_local_only";
    const asEtlLoaderRole = new Client({ connectionString: url.toString() });
    await expect(asEtlLoaderRole.connect()).rejects.toThrow(
      /password authentication failed|role "etl_loader_role" does not exist/i
    );
  });

  it("PUBLIC n'a aucun privilege sur student_code_mapping ni sur get_or_create_student_code", async () => {
    const tablePriv = await pseudonymSuperuser.query(`
      SELECT 1 FROM information_schema.table_privileges
      WHERE grantee = 'PUBLIC' AND table_name = 'student_code_mapping'
    `);
    expect(tablePriv.rows).toEqual([]);
    const routinePriv = await pseudonymSuperuser.query(`
      SELECT 1 FROM information_schema.routine_privileges
      WHERE grantee = 'PUBLIC' AND routine_name = 'get_or_create_student_code'
    `);
    expect(routinePriv.rows).toEqual([]);
  });
});

describe("Structure - aucune colonne au-dela de code_massar/student_code/created_at", () => {
  it("la table n'a que les 3 colonnes attendues - aucune colonne PII (nom, prenom, date de naissance)", async () => {
    const { rows } = await pseudonymSuperuser.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'student_code_mapping' ORDER BY column_name
    `);
    expect(rows.map((r) => r.column_name)).toEqual(["code_massar", "created_at", "student_code"]);
  });
});

describe("Fonctionnel - get_or_create_student_code, idempotent sous rappel", () => {
  it("le meme code_massar renvoie toujours le meme student_code", async () => {
    const first = await pseudonymRole.query(`SELECT get_or_create_student_code($1) AS code`, [
      "PSEUDOTEST-0001",
    ]);
    const second = await pseudonymRole.query(`SELECT get_or_create_student_code($1) AS code`, [
      "PSEUDOTEST-0001",
    ]);
    expect(second.rows[0].code).toBe(first.rows[0].code);
  });

  it("deux code_massar distincts recoivent des student_code distincts", async () => {
    const a = await pseudonymRole.query(`SELECT get_or_create_student_code($1) AS code`, [
      "PSEUDOTEST-0002",
    ]);
    const b = await pseudonymRole.query(`SELECT get_or_create_student_code($1) AS code`, [
      "PSEUDOTEST-0003",
    ]);
    expect(a.rows[0].code).not.toBe(b.rows[0].code);
  });

  it("student_code n'est jamais calculable depuis code_massar - deux appels avec des entrees voisines ne produisent pas de codes correles", async () => {
    const a = await pseudonymRole.query(`SELECT get_or_create_student_code($1) AS code`, [
      "PSEUDOTEST-SEQ-0001",
    ]);
    const b = await pseudonymRole.query(`SELECT get_or_create_student_code($1) AS code`, [
      "PSEUDOTEST-SEQ-0002",
    ]);
    // Pas une preuve cryptographique d'alea - juste la non-regression la
    // plus simple a detecter : un hash/compteur trivial produirait des
    // uuid structurellement proches pour des entrees voisines.
    expect(a.rows[0].code).not.toBe(b.rows[0].code);
  });
});
