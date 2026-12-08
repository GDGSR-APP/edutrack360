/*
 * Perimetre de app_functions_owner (migration 22) : UN proprietaire pour toutes les fonctions d'ecriture applicatives, jamais
 * au-dela. Meme discipline que meta-roles-admin-owner-perimeter : detection depuis le catalogue, fermeture par defaut, temoins.
 * Il n'a PAS BYPASSRLS (ses droits passent par des policies explicites) ; il ne peut ni supprimer ni vider une table
 * (aucun DELETE, aucun TRUNCATE) ; il ne possede aucune table.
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

const ROLE = "app_functions_owner";
const EXPECTED_FUNCTIONS = [
  "analyze_assignment_import", "annotate_observation", "app_is_central_admin", "apply_assignment_import", "create_observation", "decide_observation_reopening",
  "get_observation_referentiel", "load_teacher_referentiel", "preview_assignment_import", "request_observation_reopening", "resolve_import_unit",
  "save_observation", "set_teacher_end_date", "submit_observation",
];
const LECTURE = [
  "import_closed_values", "teachers", "units", "levels", "classes", "teacher_assignments", "user_roles", "import_unit_aliases",
  "observations", "observation_etats", "observation_evenements", "observation_referentiel_versions", "observation_niveaux", "observation_domaines",
  "observation_indicateurs", "observation_descripteurs", "observation_illustrations", "observation_mesures", "observation_mesure_options",
  "observation_classes", "observation_parametres",
];
const ECRITURE = {
  assignment_import_log: ["INSERT"], teacher_assignments: ["INSERT", "UPDATE"], teachers: ["INSERT", "UPDATE"], teacher_status_log: ["INSERT"],
  observations: ["INSERT", "UPDATE"], observation_etats: ["INSERT"], observation_evenements: ["INSERT"],
};
const EXPECTED_GRANTS = [
  ...LECTURE.map((t) => `${t}.SELECT`),
  ...Object.entries(ECRITURE).flatMap(([t, v]) => v.map((p) => `${t}.${p}`)),
].sort();
const EXPECTED_POLICIES = [
  "assignment_import_log.owner_append_only.INSERT", "import_unit_aliases.resolver_read.SELECT", "observation_etats.etats_insert.INSERT",
  "observation_evenements.evenements_insert.INSERT", "observation_evenements.evenements_select_fonctions.SELECT", "observations.observations_insert.INSERT",
  "observations.observations_update.UPDATE", "teacher_assignments.owner_write.INSERT", "teacher_assignments.owner_write_update.UPDATE",
  "teacher_status_log.owner_append_only.INSERT",
];

const ownedFunctions = async () =>
  (await su.query(`SELECT p.proname FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner WHERE r.rolname = $1 ORDER BY 1`, [ROLE])).rows.map((r) => r.proname);
const ownedRelations = async () =>
  (await su.query(`SELECT c.relname FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE r.rolname = $1`, [ROLE])).rows.map((r) => r.relname);
const tableGrants = async () =>
  (await su.query(`SELECT table_name || '.' || privilege_type AS g FROM information_schema.table_privileges WHERE grantee = $1 ORDER BY 1`, [ROLE])).rows.map((r) => r.g).sort();

describe("Perimetre de app_functions_owner - le proprietaire unique des fonctions d'ecriture applicatives", () => {
  it("possede exactement les 14 fonctions attendues, et AUCUNE table/vue/sequence", async () => {
    expect(await ownedFunctions()).toEqual(EXPECTED_FUNCTIONS);
    expect(await ownedRelations()).toEqual([]);
  });

  it("droits de table exactement ceux employes par les fonctions : lecture + INSERT/UPDATE cibles, jamais DELETE ni TRUNCATE", async () => {
    const g = await tableGrants();
    expect(g).toEqual(EXPECTED_GRANTS);
    expect(g.filter((x) => /\.(DELETE|TRUNCATE|REFERENCES|TRIGGER)$/.test(x))).toEqual([]);
  });

  it("aucun privilege de colonne en propre, et CREATE uniquement sur le schema public (necessaire a ALTER OWNER)", async () => {
    // privileges de COLONNE propres (pg_attribute.attacl) : information_schema.column_privileges melangerait les droits de table
    expect((await su.query(`SELECT 1 FROM pg_attribute a, aclexplode(a.attacl) x WHERE a.attacl IS NOT NULL AND x.grantee = $1::regrole LIMIT 1`, [ROLE])).rows).toEqual([]);
    const s = await su.query(
      `SELECT n.nspname FROM pg_namespace n WHERE n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema' AND has_schema_privilege($1, n.oid, 'CREATE') ORDER BY 1`, [ROLE]);
    expect(s.rows.map((r) => r.nspname)).toEqual(["public"]);
  });

  it("n'a AUCUN attribut dangereux (pas de BYPASSRLS, pas de connexion), n'est membre d'aucun role", async () => {
    const { rows } = await su.query(`SELECT rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = $1`, [ROLE]);
    expect(rows[0]).toEqual({ rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolcanlogin: false, rolreplication: false, rolbypassrls: false });
    const m = await su.query(`SELECT r.rolname FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles me ON me.oid = m.member WHERE me.rolname = $1`, [ROLE]);
    expect(m.rows).toEqual([]);
  });

  it("seul edutrack_schema_owner en est membre, SANS heritage (il n'a ni ses droits ni ses policies)", async () => {
    const { rows } = await su.query(
      `SELECT me.rolname AS member, m.inherit_option FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles me ON me.oid = m.member WHERE r.rolname = $1`, [ROLE]);
    expect(rows).toEqual([{ member: "edutrack_schema_owner", inherit_option: false }]);
  });

  it("les policies qui le visent sont exactement celles attendues (aucune en DELETE, aucune 'ALL')", async () => {
    const { rows } = await su.query(`SELECT tablename || '.' || policyname || '.' || cmd AS p FROM pg_policies WHERE $1 = ANY(roles) ORDER BY 1`, [ROLE]);
    expect(rows.map((r) => r.p)).toEqual(EXPECTED_POLICIES);
  });

  it("edutrack_schema_owner n'ecrit plus par ces voies : aucune policy d'ecriture ne le vise sur les tables des fonctions", async () => {
    const { rows } = await su.query(
      `SELECT tablename || '.' || policyname AS p FROM pg_policies
        WHERE 'edutrack_schema_owner' = ANY(roles) AND cmd <> 'SELECT'
          AND tablename IN ('assignment_import_log', 'teacher_assignments', 'teacher_status_log', 'import_unit_aliases', 'observations', 'observation_etats', 'observation_evenements')`);
    expect(rows).toEqual([]);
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
    it("une fonction de plus possedee par app_functions_owner est detectee", async () => {
      await derive(`CREATE FUNCTION public.zz_temoin_fn() RETURNS int LANGUAGE sql AS 'SELECT 1'; ALTER FUNCTION public.zz_temoin_fn() OWNER TO ${ROLE}`,
        async () => expect(await ownedFunctions()).toContain("zz_temoin_fn"));
      expect(await ownedFunctions()).toEqual(EXPECTED_FUNCTIONS);
    });
    it("un DELETE accorde est detecte", async () => {
      await derive(`GRANT DELETE ON teachers TO ${ROLE}`, async () => expect(await tableGrants()).toContain("teachers.DELETE"));
      expect(await tableGrants()).toEqual(EXPECTED_GRANTS);
    });
    it("BYPASSRLS accorde est detecte", async () => {
      await derive(`ALTER ROLE ${ROLE} BYPASSRLS`, async () =>
        expect((await su.query(`SELECT rolbypassrls FROM pg_roles WHERE rolname = $1`, [ROLE])).rows[0].rolbypassrls).toBe(true));
      expect((await su.query(`SELECT rolbypassrls FROM pg_roles WHERE rolname = $1`, [ROLE])).rows[0].rolbypassrls).toBe(false);
    });
  });
});
