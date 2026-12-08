/*
 * Demande du directeur de projet (04/12/2026) : le defaut "edutrack_schema_owner herite les droits d'un proprietaire
 * d'administration" est apparu QUATRE fois (roles_admin_owner, grants_admin_owner, auth_bootstrap_owner,
 * etl_loader_owner) ; corrige au cas par cas il reviendrait avec le cinquieme proprietaire.
 *
 * Ce meta-test est donc GENERIQUE, detecte par le catalogue et ne nomme aucun proprietaire :
 *   - edutrack_schema_owner n'a AUCUNE appartenance heritante (inherit_option) a quelque role que ce soit ;
 *   - pg_has_role(..., 'USAGE') (heritage, transitif compris) est faux pour tout autre role de la base, sauf les
 *     roles predefinis pg_* (non concernes : aucun n'est accorde ici, et la liste est verifiee a part) ;
 *   - toute appartenance qu'il possede est donc "sans heritage" (SET seul, necessaire a ALTER ... OWNER TO).
 * Temoin : un role NOLOGIN accorde AVEC heritage, dans une transaction annulee, DOIT etre detecte.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });

const SCHEMA_OWNER = "edutrack_schema_owner";
let su;

beforeAll(async () => {
  su = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await su.connect();
});
afterAll(async () => {
  await su.end();
});

/** Roles dont edutrack_schema_owner herite (directement ou transitivement). Vide attendu. */
async function heritages(client) {
  const direct = await client.query(
    `SELECT r.rolname AS role FROM pg_auth_members m
       JOIN pg_roles r ON r.oid = m.roleid
      WHERE m.member = $1::regrole AND m.inherit_option
      ORDER BY 1`, [SCHEMA_OWNER]);
  const transitif = await client.query(
    `SELECT r.rolname AS role FROM pg_roles r
      WHERE r.rolname <> $1 AND pg_has_role($1, r.oid, 'USAGE')
      ORDER BY 1`, [SCHEMA_OWNER]);
  return { direct: direct.rows.map((x) => x.role), transitif: transitif.rows.map((x) => x.role) };
}

describe("edutrack_schema_owner n'herite d'AUCUN role (generique, catalogue)", () => {
  it("aucune appartenance heritante, directe ou transitive", async () => {
    expect(await heritages(su)).toEqual({ direct: [], transitif: [] });
  });

  it("garde-fou de la detection : il existe bien des proprietaires d'administration dont il est membre sans heritage", async () => {
    const { rows } = await su.query(
      `SELECT r.rolname, m.inherit_option FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
        WHERE m.member = $1::regrole AND r.rolname LIKE '%\\_owner' ORDER BY 1`, [SCHEMA_OWNER]);
    // si cette liste etait vide, le test ci-dessus ne verifierait rien : on exige les quatre connus, tous sans heritage
    expect(rows.map((x) => x.rolname)).toEqual(
      expect.arrayContaining(["auth_bootstrap_owner", "etl_loader_owner", "grants_admin_owner", "roles_admin_owner"]));
    expect(rows.every((x) => x.inherit_option === false)).toBe(true);
  });

  describe("TEMOIN : un role qui hérite (cinquieme proprietaire hypothetique) est DETECTE, puis tout est retabli", () => {
    const r = {};
    beforeAll(async () => {
      await su.query("BEGIN");
      try {
        await su.query("CREATE ROLE temoin_cinquieme_owner NOLOGIN");
        await su.query(`GRANT temoin_cinquieme_owner TO ${SCHEMA_OWNER} WITH INHERIT TRUE`);
        r.vu = await heritages(su);
      } finally {
        await su.query("ROLLBACK");
      }
      r.apres = await heritages(su);
      r.reste = (await su.query("SELECT 1 FROM pg_roles WHERE rolname = 'temoin_cinquieme_owner'")).rowCount;
    });
    it("l'heritage direct du temoin est detecte", () => expect(r.vu.direct).toEqual(["temoin_cinquieme_owner"]));
    it("l'heritage transitif du temoin est detecte", () => expect(r.vu.transitif).toEqual(["temoin_cinquieme_owner"]));
    it("apres annulation, plus aucun heritage", () => expect(r.apres).toEqual({ direct: [], transitif: [] }));
    it("apres annulation, le role temoin n'existe plus", () => expect(r.reste).toBe(0));
  });

  it("TEMOIN : un role accorde SANS heritage n'est pas signale (le test ne crie pas au loup)", async () => {
    await su.query("BEGIN");
    try {
      await su.query("CREATE ROLE temoin_sans_heritage NOLOGIN");
      await su.query(`GRANT temoin_sans_heritage TO ${SCHEMA_OWNER} WITH INHERIT FALSE`);
      expect(await heritages(su)).toEqual({ direct: [], transitif: [] });
    } finally {
      await su.query("ROLLBACK");
    }
  });
});
