/*
 * INVARIANT (directeur de projet, 04/12/2026) : aucune fonction SECURITY DEFINER accordee a app_role n'appartient a
 * edutrack_schema_owner. Argument (celui de roles_admin_owner) : edutrack_schema_owner peut supprimer une table, donc une
 * fonction SECURITY DEFINER qui lui appartient s'executerait avec ce pouvoir. Les fonctions d'ecriture applicatives ont UN
 * proprietaire : app_functions_owner (migration 22), tous modules confondus, import compris.
 * Detection depuis le catalogue systeme, fermeture par defaut (toute fonction nouvelle est examinee), temoins qui prouvent que la
 * detection voit une derive ; has_function_privilege('app_role') couvre aussi un droit obtenu via PUBLIC (defaut PostgreSQL).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });

let su;
beforeAll(async () => {
  su = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await su.connect();
});
afterAll(async () => {
  await su.end();
});

const EXPOSEES = `
  SELECT p.oid::regprocedure::text AS fn, r.rolname AS proprietaire
    FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND has_function_privilege('app_role', p.oid, 'EXECUTE')`;
const fautives = async () => (await su.query(`${EXPOSEES} AND r.rolname = 'edutrack_schema_owner' ORDER BY 1`)).rows.map((r) => r.fn);
const exposees = async () => (await su.query(`${EXPOSEES} ORDER BY 1`)).rows;

describe("aucune fonction SECURITY DEFINER accordee a app_role n'appartient a edutrack_schema_owner", () => {
  it("INVARIANT : aucune", async () => {
    expect(await fautives()).toEqual([]);
  });

  describe("garde-fou de la detection : il existe bien des fonctions exposees, chez des proprietaires dedies, dont l'import", () => {
    let e;
    beforeAll(async () => { e = await exposees(); });
    it("au moins 12 fonctions sont exposees", () => expect(e.length).toBeGreaterThanOrEqual(12));
    it("les proprietaires sont dedies : app_functions_owner et auth_bootstrap_owner", () => expect([...new Set(e.map((x) => x.proprietaire))].sort()).toEqual(["app_functions_owner", "auth_bootstrap_owner"]));
    it.each(["apply_assignment_import", "preview_assignment_import", "load_teacher_referentiel", "set_teacher_end_date", "resolve_import_unit",
             "create_observation", "save_observation", "submit_observation", "request_observation_reopening", "decide_observation_reopening", "get_observation_referentiel"])(
      "%s appartient a app_functions_owner", (f) => {
        const proprio = Object.fromEntries(e.map((x) => [x.fn.replace(/\(.*/, ""), x.proprietaire]));
        expect(proprio[f]).toBe("app_functions_owner");
      });
  });

  describe("temoins : la detection voit une derive (transaction annulee)", () => {
    const derive = async (sql, verifier) => {
      await su.query("BEGIN");
      try {
        await su.query(sql);
        await verifier();
      } finally {
        await su.query("ROLLBACK");
      }
    };
    const TEMOIN = `CREATE FUNCTION public.zz_temoin_definer() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = '' AS 'SELECT 1';`;

    it("TEMOIN : une fonction SECURITY DEFINER du schema owner, accordee a app_role, est detectee ; rien ne reste apres", async () => {
      await derive(`${TEMOIN} ALTER FUNCTION public.zz_temoin_definer() OWNER TO edutrack_schema_owner; REVOKE ALL ON FUNCTION public.zz_temoin_definer() FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.zz_temoin_definer() TO app_role`,
        async () => expect(await fautives()).toEqual(["zz_temoin_definer()"]));
      expect(await fautives()).toEqual([]);
    });
    it("TEMOIN : accordee seulement via PUBLIC (defaut PostgreSQL), elle est detectee aussi", async () => {
      await derive(`${TEMOIN} ALTER FUNCTION public.zz_temoin_definer() OWNER TO edutrack_schema_owner`,
        async () => expect(await fautives()).toEqual(["zz_temoin_definer()"]));
    });
    it("TEMOIN : la meme fonction chez app_functions_owner n'est pas signalee (le test ne crie pas au loup)", async () => {
      await derive(`${TEMOIN} ALTER FUNCTION public.zz_temoin_definer() OWNER TO app_functions_owner; GRANT EXECUTE ON FUNCTION public.zz_temoin_definer() TO app_role`,
        async () => expect(await fautives()).toEqual([]));
    });
    it("TEMOIN : une fonction SECURITY DEFINER du schema owner NON accordee a app_role (fonction interne) n'est pas signalee", async () => {
      await derive(`${TEMOIN} ALTER FUNCTION public.zz_temoin_definer() OWNER TO edutrack_schema_owner; REVOKE ALL ON FUNCTION public.zz_temoin_definer() FROM PUBLIC`,
        async () => expect(await fautives()).toEqual([]));
    });
  });
});
