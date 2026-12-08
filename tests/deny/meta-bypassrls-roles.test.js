/*
 * Demande explicite du directeur de projet (2026-11-26), apres
 * acceptation de la structure de chargement : le nombre de roles
 * BYPASSRLS croit (auth_bootstrap_owner, grants_admin_owner,
 * etl_loader_owner) - exactement la derive qui a produit les 609 droits
 * de la base source (docs/phase0/signalement-etat-source.md). Un seul
 * meta-test recense TOUS les roles BYPASSRLS de la base applicative,
 * avec une liste explicite et justifiee, pas une liste eparpillee entre
 * les meta-tests par role (meta-auth-bootstrap-owner-perimeter.test.js,
 * meta-grants-admin-owner-perimeter.test.js,
 * meta-etl-loader-owner-perimeter.test.js), qui verifient chacun un seul
 * role en profondeur mais ne donnent jamais la vue d'ensemble demandee
 * ici. Detection depuis le catalogue systeme, pas suppose.
 *
 * `edutrack_super_test` est exclu : c'est le compte superutilisateur de
 * TEST (equivalent du superutilisateur de la plateforme/Coolify en
 * production), pas un role du modele applicatif de ce projet - un
 * superutilisateur contourne RLS de toute facon, BYPASSRLS ou non, et
 * n'est pas "ajoute" par ce projet. Exclu par rolsuper, pas par nom -
 * verifie separement ci-dessous qu'AUCUN role de la liste n'est
 * lui-meme superutilisateur (sinon l'exclusion masquerait une derive
 * reelle).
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

// Liste explicite, avec la justification de necessite MECANIQUE de
// chacun (pas "pratique" ou "plus simple") - toute addition future doit
// passer par une mise a jour deliberee de cette liste, jamais silencieuse.
const ALLOWED_BYPASSRLS_ROLES = {
  auth_bootstrap_owner:
    "ADR 0001 - find_or_create_user doit creer la toute premiere ligne d'un " +
    "utilisateur alors que self_only + FORCE ROW LEVEL SECURITY bloquent meme " +
    "le proprietaire (edutrack_schema_owner, qui n'a pas BYPASSRLS) avant que " +
    "l'identite n'existe pour se filtrer elle-meme.",
  grants_admin_owner:
    "ADR 0002 - administrer user_unit_grants/users POUR UN AUTRE utilisateur " +
    "que soi-meme est bloque par la meme policy self_only + FORCE ROW LEVEL " +
    "SECURITY, y compris pour edutrack_schema_owner lui-meme.",
  etl_loader_owner:
    "ADR 0003 - le rechargement complet ecrit a travers plusieurs unites " +
    "(potentiellement les 18 ecoles) dans un seul run ; unit_isolation_select " +
    "+ FORCE ROW LEVEL SECURITY exigeraient de poser puis reposer le contexte " +
    "unite par unite pour un role sans BYPASSRLS.",
};

// Seul edutrack_schema_owner doit etre membre de chacun de ces roles -
// c'est ce qui lui permet d'ALTER OWNER les objets qui leur appartiennent
// (meme mecanisme que les meta-tests par role, mais recense ici pour les
// TROIS a la fois, dans un seul controle).
const LEGITIMATE_MEMBER = "edutrack_schema_owner";

describe("Meta - recensement de TOUS les roles BYPASSRLS de la base applicative", () => {
  it("aucun role BYPASSRLS non-superutilisateur au-dela de la liste explicite et justifiee", async () => {
    const { rows } = await superuser.query(`
      SELECT rolname FROM pg_roles WHERE rolbypassrls = true AND rolsuper = false
    `);
    const actual = new Set(rows.map((r) => r.rolname));
    const expected = new Set(Object.keys(ALLOWED_BYPASSRLS_ROLES));
    expect(
      actual,
      "tout role BYPASSRLS doit figurer dans ALLOWED_BYPASSRLS_ROLES avec sa justification mecanique, jamais ajoute en silence"
    ).toEqual(expected);
  });

  it("aucun role de la liste n'est lui-meme superutilisateur (sinon BYPASSRLS serait redondant avec un privilege encore plus large)", async () => {
    const { rows } = await superuser.query(`
      SELECT rolname, rolsuper FROM pg_roles WHERE rolname = ANY($1::text[])
    `, [Object.keys(ALLOWED_BYPASSRLS_ROLES)]);
    expect(rows).toHaveLength(Object.keys(ALLOWED_BYPASSRLS_ROLES).length);
    for (const row of rows) {
      expect(row.rolsuper, `${row.rolname} ne doit pas etre superutilisateur`).toBe(false);
    }
  });

  it("chaque role justifie possede une raison mecanique non vide, pas un texte vide ou generique", async () => {
    for (const [role, reason] of Object.entries(ALLOWED_BYPASSRLS_ROLES)) {
      expect(reason.length, `${role} doit avoir une justification`).toBeGreaterThan(20);
    }
  });

  it("seul edutrack_schema_owner est membre d'un de ces roles, jamais un autre - pour les trois a la fois", async () => {
    const { rows } = await superuser.query(`
      SELECT r.rolname AS bypassrls_role, me.rolname AS member
      FROM pg_auth_members m
      JOIN pg_roles r ON r.oid = m.roleid
      JOIN pg_roles me ON me.oid = m.member
      WHERE r.rolname = ANY($1::text[])
      ORDER BY 1, 2
    `, [Object.keys(ALLOWED_BYPASSRLS_ROLES)]);

    const unexpected = rows.filter((row) => row.member !== LEGITIMATE_MEMBER);
    expect(unexpected, "aucun role autre qu'edutrack_schema_owner ne doit etre membre d'un role BYPASSRLS").toEqual([]);

    const actualMembership = new Set(rows.map((r) => r.bypassrls_role));
    const expectedMembership = new Set(Object.keys(ALLOWED_BYPASSRLS_ROLES));
    expect(
      actualMembership,
      "edutrack_schema_owner doit etre membre exactement des 3 roles BYPASSRLS (necessaire pour ALTER OWNER leurs objets)"
    ).toEqual(expectedMembership);
  });

  /*
   * Preuve par mutation, demandee explicitement : un role fautif
   * (BYPASSRLS, hors liste) fait echouer le premier controle ci-dessus ;
   * un role legitime devenu membre d'un role BYPASSRLS fait echouer le
   * quatrieme. Les deux sont annules a la fin, reussis ou pas - jamais
   * laisses en place.
   */
  describe("preuve par mutation : un role BYPASSRLS non declare fait echouer le controle de liste, puis est annule", () => {
    const r = {};
    const liste = async () => new Set((await superuser.query(`SELECT rolname FROM pg_roles WHERE rolbypassrls = true AND rolsuper = false`)).rows.map((x) => x.rolname));
    beforeAll(async () => {
      await superuser.query(`CREATE ROLE meta_bypassrls_mutation_test NOLOGIN BYPASSRLS`);
      try {
        r.pendant = await liste();
      } finally {
        await superuser.query(`DROP ROLE meta_bypassrls_mutation_test`);
      }
      r.apres = await liste();
    });
    it("le controle de liste echoue : la liste observee differe de la liste declaree", () => expect(r.pendant).not.toEqual(new Set(Object.keys(ALLOWED_BYPASSRLS_ROLES))));
    it("le role de mutation est vu par le controle", () => expect(r.pendant.has("meta_bypassrls_mutation_test")).toBe(true));
    it("apres annulation, la liste observee redevient la liste declaree", () => expect(r.apres).toEqual(new Set(Object.keys(ALLOWED_BYPASSRLS_ROLES))));
  });

  it("preuve par mutation : un role devenu membre d'un role BYPASSRLS fait echouer le controle de membres, puis est annule", async () => {
    await superuser.query(`CREATE ROLE meta_membership_mutation_test NOLOGIN`);
    await superuser.query(`GRANT etl_loader_owner TO meta_membership_mutation_test`);
    try {
      const { rows } = await superuser.query(`
        SELECT me.rolname AS member
        FROM pg_auth_members m
        JOIN pg_roles r ON r.oid = m.roleid
        JOIN pg_roles me ON me.oid = m.member
        WHERE r.rolname = 'etl_loader_owner'
      `);
      const unexpected = rows.filter((row) => row.member !== LEGITIMATE_MEMBER);
      expect(unexpected.length).toBeGreaterThan(0);
    } finally {
      await superuser.query(`REVOKE etl_loader_owner FROM meta_membership_mutation_test`);
      await superuser.query(`DROP ROLE meta_membership_mutation_test`);
    }

    const { rows: after } = await superuser.query(`
      SELECT me.rolname AS member
      FROM pg_auth_members m
      JOIN pg_roles r ON r.oid = m.roleid
      JOIN pg_roles me ON me.oid = m.member
      WHERE r.rolname = 'etl_loader_owner'
    `);
    expect(after.map((r) => r.member)).toEqual([LEGITIMATE_MEMBER]);
  });
});
