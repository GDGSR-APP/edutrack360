/*
 * Meme discipline que meta-grants-admin-owner-perimeter appliquee a roles_admin_owner (ADR 0004) :
 * detection depuis le catalogue systeme, fermeture par defaut, temoins qui prouvent que la detection voit
 * une derive. Difference voulue : roles_admin_owner n'a PAS BYPASSRLS (ses droits passent par des policies
 * explicites), donc il ne figure PAS dans meta-bypassrls-roles - et ce test verifie qu'il n'y entre pas.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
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

const EXPECTED_OWNED_FUNCTIONS = ["grant_user_role", "revoke_user_role"];
const EXPECTED_TABLE_GRANTS = [
  "role_audit_log.INSERT",
  "user_roles.DELETE",
  "user_roles.INSERT",
  "user_roles.SELECT",
];
const EXPECTED_POLICIES = ["role_audit_log.owner_append_only.INSERT", "user_roles.roles_admin_delete.DELETE", "user_roles.roles_admin_insert.INSERT"];

const ownedFunctions = async () =>
  (await superuser.query(
    `SELECT p.proname FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner WHERE r.rolname = 'roles_admin_owner' ORDER BY 1`
  )).rows.map((r) => r.proname);
const ownedRelations = async () =>
  (await superuser.query(
    `SELECT c.relname FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE r.rolname = 'roles_admin_owner'`
  )).rows.map((r) => r.relname);
const tableGrants = async () =>
  (await superuser.query(
    `SELECT table_name || '.' || privilege_type AS g FROM information_schema.table_privileges WHERE grantee = 'roles_admin_owner' ORDER BY 1`
  )).rows.map((r) => r.g);

describe("Perimetre de roles_admin_owner - jamais au-dela de l'administration des roles applicatifs", () => {
  it("ne possede aucune table/vue/sequence/index", async () => {
    expect(await ownedRelations()).toEqual([]);
  });

  it("ne possede exactement que grant_user_role et revoke_user_role", async () => {
    expect(await ownedFunctions()).toEqual(EXPECTED_OWNED_FUNCTIONS);
  });

  it("n'a recu que SELECT/INSERT/DELETE sur user_roles et INSERT sur role_audit_log, rien d'autre", async () => {
    expect(await tableGrants()).toEqual(EXPECTED_TABLE_GRANTS);
  });

  it("n'a aucun privilege de colonne ailleurs, et CREATE uniquement sur le schema public (necessaire a ALTER OWNER)", async () => {
    const cols = await superuser.query(`SELECT 1 FROM information_schema.column_privileges WHERE grantee = 'roles_admin_owner'
       AND table_name NOT IN ('user_roles', 'role_audit_log')`);
    expect(cols.rows).toEqual([]);
    const schemas = await superuser.query(
      `SELECT n.nspname FROM pg_namespace n
       WHERE n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'
         AND has_schema_privilege('roles_admin_owner', n.oid, 'CREATE') ORDER BY 1`
    );
    expect(schemas.rows.map((r) => r.nspname)).toEqual(["public"]);
  });

  it("n'est membre d'aucun autre role, et n'a AUCUN attribut dangereux (pas de BYPASSRLS non plus)", async () => {
    const m = await superuser.query(
      `SELECT r.rolname FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles me ON me.oid = m.member WHERE me.rolname = 'roles_admin_owner'`
    );
    expect(m.rows).toEqual([]);
    const { rows } = await superuser.query(
      `SELECT rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = 'roles_admin_owner'`
    );
    expect(rows[0]).toEqual({ rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolcanlogin: false, rolreplication: false, rolbypassrls: false });
  });

  it("seul edutrack_schema_owner en est membre, SANS heritage (INHERIT FALSE : il n'en a ni les droits ni les policies)", async () => {
    const { rows } = await superuser.query(
      `SELECT me.rolname AS member, m.inherit_option FROM pg_auth_members m
       JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles me ON me.oid = m.member WHERE r.rolname = 'roles_admin_owner'`
    );
    expect(rows).toEqual([{ member: "edutrack_schema_owner", inherit_option: false }]);
  });

  it("les policies qui le visent sont exactement les trois d'ecriture", async () => {
    const { rows } = await superuser.query(
      `SELECT tablename || '.' || policyname || '.' || cmd AS p FROM pg_policies
       WHERE 'roles_admin_owner' = ANY(roles) ORDER BY 1`
    );
    expect(rows.map((r) => r.p)).toEqual(EXPECTED_POLICIES);
  });

  it("ses deux fonctions ne sont EXECUTE-ables que par edutrack_schema_owner et lui-meme (jamais app_role, jamais PUBLIC)", async () => {
    const { rows } = await superuser.query(
      `SELECT routine_name, grantee FROM information_schema.routine_privileges
       WHERE routine_name IN ('grant_user_role', 'revoke_user_role') ORDER BY 1, 2`
    );
    expect(rows).toEqual([
      { routine_name: "grant_user_role", grantee: "edutrack_schema_owner" },
      { routine_name: "grant_user_role", grantee: "roles_admin_owner" },
      { routine_name: "revoke_user_role", grantee: "edutrack_schema_owner" },
      { routine_name: "revoke_user_role", grantee: "roles_admin_owner" },
    ]);
  });

  it("edutrack_schema_owner ne possede AUCUNE fonction SECURITY DEFINER qui ecrit dans user_roles / role_audit_log", async () => {
    const { rows } = await superuser.query(
      `SELECT p.proname FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
       WHERE r.rolname = 'edutrack_schema_owner' AND p.prosecdef
         AND p.prosrc ~* '(insert\\s+into|delete\\s+from|update)\\s+public\\.(user_roles|role_audit_log)'`
    );
    expect(rows).toEqual([]);
  });

  describe("temoins : la detection voit une derive (transaction annulee)", () => {
    const derive = async (sql, verifier) => {
      await superuser.query("BEGIN");
      try {
        await superuser.query(sql);
        await verifier();
      } finally {
        await superuser.query("ROLLBACK");
      }
    };
    it("une fonction de plus possedee par roles_admin_owner est detectee", async () => {
      await derive(
        `CREATE FUNCTION public.zz_temoin_roles() RETURNS int LANGUAGE sql AS 'SELECT 1';
         ALTER FUNCTION public.zz_temoin_roles() OWNER TO roles_admin_owner`,
        async () => expect(await ownedFunctions()).toEqual(["grant_user_role", "revoke_user_role", "zz_temoin_roles"])
      );
      expect(await ownedFunctions()).toEqual(EXPECTED_OWNED_FUNCTIONS);
    });
    it("un droit de table de plus est detecte", async () => {
      await derive(`GRANT UPDATE ON user_roles TO roles_admin_owner`, async () =>
        expect(await tableGrants()).toContain("user_roles.UPDATE")
      );
      expect(await tableGrants()).toEqual(EXPECTED_TABLE_GRANTS);
    });
    it("BYPASSRLS ajoute au role est detecte", async () => {
      await derive(`ALTER ROLE roles_admin_owner BYPASSRLS`, async () => {
        const { rows } = await superuser.query(`SELECT rolbypassrls FROM pg_roles WHERE rolname = 'roles_admin_owner'`);
        expect(rows[0].rolbypassrls).toBe(true);
      });
      const { rows } = await superuser.query(`SELECT rolbypassrls FROM pg_roles WHERE rolname = 'roles_admin_owner'`);
      expect(rows[0].rolbypassrls).toBe(false);
    });
  });
});
