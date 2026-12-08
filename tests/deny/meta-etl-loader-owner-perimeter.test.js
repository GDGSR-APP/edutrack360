/*
 * Meme discipline que auth_bootstrap_owner/grants_admin_owner appliquee a
 * etl_loader_owner (Phase 7, structure de chargement) : detection depuis
 * le catalogue systeme, pas une liste ecrite a la main, fermeture par
 * defaut. Voir docs/architecture/adr-0003-structure-de-chargement-etl.md.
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

beforeAll(async () => {
  superuser = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await superuser.connect();
});

afterAll(async () => {
  await superuser.end();
});

const EXPECTED_OWNED_RELATIONS = new Set(["source_unit_mappings", "load_quarantine"]);
const EXPECTED_OWNED_FUNCTIONS = new Set([
  "start_school_year_reload",
  "load_grade",
  "load_student_average",
  "finish_school_year_reload",
  "fail_school_year_reload",
  "list_quarantine",
]);
// classes/grades/student_averages/etl_load_runs/units/levels/subjects/periods
// sont possedees par edutrack_schema_owner, pas etl_loader_owner - ce
// dernier recoit un GRANT explicite dessus (migration 15), different
// d'une propriete.
const EXPECTED_TABLE_GRANTS = new Set([
  "units.SELECT",
  "levels.SELECT",
  "subjects.SELECT",
  "periods.SELECT",
  "classes.SELECT",
  "classes.INSERT",
  "grades.SELECT",
  "grades.INSERT",
  "grades.UPDATE",
  "grades.DELETE",
  "student_averages.SELECT",
  "student_averages.INSERT",
  "student_averages.UPDATE",
  "student_averages.DELETE",
  "etl_load_runs.SELECT",
  "etl_load_runs.INSERT",
  "etl_load_runs.UPDATE",
]);
// Le proprietaire apparait aussi implicitement comme grantee EXECUTE sur
// ses propres fonctions (meme comportement deja observe pour
// find_or_create_user/grant_unit_access). etl_loader_role est le SEUL
// autre grantee legitime - jamais app_role, jamais PUBLIC.
const LEGITIMATE_GRANTEES = new Set(["etl_loader_owner", "etl_loader_role"]);
const EXPECTED_ROUTINE_GRANTS = new Set([
  "start_school_year_reload.etl_loader_owner.EXECUTE",
  "load_grade.etl_loader_owner.EXECUTE",
  "load_student_average.etl_loader_owner.EXECUTE",
  "finish_school_year_reload.etl_loader_owner.EXECUTE",
  "fail_school_year_reload.etl_loader_owner.EXECUTE",
  "list_quarantine.etl_loader_owner.EXECUTE",
  "start_school_year_reload.etl_loader_role.EXECUTE",
  "load_grade.etl_loader_role.EXECUTE",
  "load_student_average.etl_loader_role.EXECUTE",
  "finish_school_year_reload.etl_loader_role.EXECUTE",
  "fail_school_year_reload.etl_loader_role.EXECUTE",
  "list_quarantine.etl_loader_role.EXECUTE",
]);

describe("Perimetre de etl_loader_owner - jamais au-dela de la structure de chargement", () => {
  it("ne possede exactement que les 2 tables de la structure de chargement", async () => {
    // relkind = 'r' : une table possedee possede aussi, implicitement, son
    // index de cle primaire/contrainte unique et sa table TOAST - pas une
    // propriete distincte a auditer ici, filtree pour ne garder que les
    // tables de base elles-memes (trouvaille reelle, execution locale).
    const { rows } = await superuser.query(`
      SELECT c.relname FROM pg_class c
      JOIN pg_roles r ON r.oid = c.relowner
      WHERE r.rolname = 'etl_loader_owner' AND c.relkind = 'r'
    `);
    expect(new Set(rows.map((r) => r.relname))).toEqual(EXPECTED_OWNED_RELATIONS);
  });

  it("ne possede exactement que les 6 fonctions de chargement", async () => {
    const { rows } = await superuser.query(`
      SELECT p.proname FROM pg_proc p
      JOIN pg_roles r ON r.oid = p.proowner
      WHERE r.rolname = 'etl_loader_owner'
    `);
    expect(new Set(rows.map((r) => r.proname))).toEqual(EXPECTED_OWNED_FUNCTIONS);
  });

  it("n'a recu exactement que les grants de lecture/ecriture necessaires au chargement, rien d'autre table", async () => {
    // Exclut les 2 tables possedees par etl_loader_owner lui-meme :
    // information_schema.table_privileges liste aussi le controle complet
    // implicite du proprietaire sur sa propre table comme s'il s'agissait
    // d'un GRANT explicite (DELETE/INSERT/REFERENCES/SELECT/TRIGGER/
    // TRUNCATE/UPDATE) - trivialement vrai pour un proprietaire, pas
    // interessant a auditer colonne par colonne ici ; leur fermeture par
    // defaut (RLS forcee, zero policy) est verifiee separement ci-dessous.
    const { rows } = await superuser.query(`
      SELECT table_name, privilege_type FROM information_schema.table_privileges
      WHERE grantee = 'etl_loader_owner'
        AND table_name NOT IN ('source_unit_mappings', 'load_quarantine')
    `);
    const actual = new Set(rows.map((r) => `${r.table_name}.${r.privilege_type}`));
    expect(actual).toEqual(EXPECTED_TABLE_GRANTS);
  });

  it("n'est membre d'aucun autre role", async () => {
    const { rows } = await superuser.query(`
      SELECT r.rolname FROM pg_auth_members m
      JOIN pg_roles r ON r.oid = m.roleid
      JOIN pg_roles me ON me.oid = m.member
      WHERE me.rolname = 'etl_loader_owner'
    `);
    expect(rows).toEqual([]);
  });

  it("n'a aucun attribut de role dangereux au-dela de BYPASSRLS (la necessite connue et approuvee)", async () => {
    const { rows } = await superuser.query(`
      SELECT rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls
      FROM pg_roles WHERE rolname = 'etl_loader_owner'
    `);
    expect(rows[0]).toEqual({
      rolsuper: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolcanlogin: false,
      rolreplication: false,
      rolbypassrls: true,
    });
  });

  it("les 6 fonctions ne sont EXECUTE-ables QUE par etl_loader_owner et etl_loader_role (jamais app_role, jamais PUBLIC)", async () => {
    const { rows } = await superuser.query(`
      SELECT routine_name, grantee, privilege_type FROM information_schema.routine_privileges
      WHERE routine_name IN ('start_school_year_reload', 'load_grade', 'load_student_average', 'finish_school_year_reload', 'fail_school_year_reload', 'list_quarantine')
    `);
    const unexpectedGrantees = rows.filter((r) => !LEGITIMATE_GRANTEES.has(r.grantee));
    expect(unexpectedGrantees).toEqual([]);
    const actual = new Set(rows.map((r) => `${r.routine_name}.${r.grantee}.${r.privilege_type}`));
    expect(actual).toEqual(EXPECTED_ROUTINE_GRANTS);
  });

  describe("les 2 tables possedees sont fermees par defaut : RLS activee ET forcee, aucune policy", () => {
    const lignes = {};
    beforeAll(async () => {
      const { rows } = await superuser.query(`
        SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
          (SELECT count(*) FROM pg_policies p WHERE p.tablename = c.relname) AS policy_count
        FROM pg_class c
        WHERE c.relname IN ('source_unit_mappings', 'load_quarantine')
        ORDER BY c.relname
      `);
      for (const row of rows) lignes[row.relname] = row;
    });
    it.each(["source_unit_mappings", "load_quarantine"])("%s : RLS activee", (t) => expect(lignes[t]?.relrowsecurity).toBe(true));
    it.each(["source_unit_mappings", "load_quarantine"])("%s : RLS forcee", (t) => expect(lignes[t]?.relforcerowsecurity).toBe(true));
    it.each(["source_unit_mappings", "load_quarantine"])("%s : aucune policy (fermee par defaut)", (t) => expect(Number(lignes[t]?.policy_count)).toBe(0));
  });
});
