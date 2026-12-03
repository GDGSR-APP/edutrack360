/*
 * Meta-test : resolve_import_unit est la SEULE fonction touchant import_unit_aliases
 * qui soit accordee a app_role (decision du directeur de projet, 03/12/2026).
 *
 * Detection par le CODE, pas par une liste ecrite a la main : toute fonction du schema
 * public dont le corps mentionne la table (ou qui est un declencheur sur elle) et sur
 * laquelle app_role a EXECUTE doit etre exactement resolve_import_unit. Une fonction
 * ajoutee plus tard qui lit ou ecrit la table ET est accordee a app_role fait echouer ce
 * test - les fonctions temoins ci-dessous prouvent que la detection voit ce cas.
 *
 * Complementaire de meta-view-exposure-isolation (liste de justification par fonction) :
 * celui-ci fixe le LIEN avec cette table precise.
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

async function fonctionsLieesAppRole() {
  const { rows } = await superuser.query(`
    SELECT p.proname
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND has_function_privilege('app_role', p.oid, 'EXECUTE')
      AND (
        p.prosrc ILIKE '%import_unit_aliases%'
        OR EXISTS (SELECT 1 FROM pg_trigger t
                   WHERE t.tgfoid = p.oid AND t.tgrelid = 'public.import_unit_aliases'::regclass)
      )
    ORDER BY 1
  `);
  return rows.map((r) => r.proname);
}

describe("Meta - import_unit_aliases : une seule fonction accordee a app_role", () => {
  it("seule resolve_import_unit est accordee a app_role parmi les fonctions liees a la table", async () => {
    expect(await fonctionsLieesAppRole()).toEqual(["resolve_import_unit"]);
  });

  it("TEMOIN : une fonction lisant la table et accordee a app_role est detectee (le meta-test peut echouer)", async () => {
    await superuser.query("BEGIN");
    try {
      await superuser.query(
        `CREATE FUNCTION public.zz_temoin_lit_alias() RETURNS bigint LANGUAGE sql SECURITY DEFINER
           AS $f$ SELECT count(*) FROM public.import_unit_aliases $f$`
      );
      await superuser.query("GRANT EXECUTE ON FUNCTION public.zz_temoin_lit_alias() TO app_role");
      expect(await fonctionsLieesAppRole()).toEqual(["resolve_import_unit", "zz_temoin_lit_alias"]);
    } finally {
      await superuser.query("ROLLBACK");
    }
    expect(await fonctionsLieesAppRole()).toEqual(["resolve_import_unit"]);
  });

  it("TEMOIN : une fonction accordee via PUBLIC (defaut PostgreSQL) est aussi detectee", async () => {
    await superuser.query("BEGIN");
    try {
      // Pas de REVOKE : EXECUTE est accorde a PUBLIC par defaut, donc a app_role.
      await superuser.query(
        `CREATE FUNCTION public.zz_temoin_public() RETURNS bigint LANGUAGE sql
           AS $f$ SELECT count(*) FROM public.import_unit_aliases $f$`
      );
      expect(await fonctionsLieesAppRole()).toContain("zz_temoin_public");
    } finally {
      await superuser.query("ROLLBACK");
    }
  });
});
