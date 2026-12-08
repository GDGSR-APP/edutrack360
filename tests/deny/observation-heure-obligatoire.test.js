/*
 * Migration 26 : l'heure de debut de la seance est obligatoire. Le delai de 48 h est une mesure de conformite ; une fiche sans heure
 * le calculerait depuis minuit, sur une autre base que les autres, sans rien signaler. Une observation ne se supprime pas :
 * la contrainte doit donc etre dans la base (NOT NULL), et la migration ne doit JAMAIS inventer une heure pour une fiche existante.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const migration = createRequire(import.meta.url)("../../migrations/20261204000026_heure_de_debut_obligatoire.cjs");
const sqlDeLaMigration = () => {
  let sql = "";
  migration.up({ sql: (t) => { sql += t; } });
  // la partie « fiches et contrainte » seulement : la base de test est deja migree, le remplacement de fonction (apres SET LOCAL ROLE) n'a plus d'objet
  return sql.split("SET LOCAL ROLE")[0];
};

let su;
beforeAll(async () => {
  su = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await su.connect();
});
afterAll(async () => {
  await su.end();
});

describe("catalogue : la contrainte est dans la base", () => {
  it("observations.horaire est NOT NULL", async () => {
    const { rows } = await su.query(`SELECT is_nullable FROM information_schema.columns WHERE table_name = 'observations' AND column_name = 'horaire'`);
    expect(rows).toEqual([{ is_nullable: "NO" }]);
  });
  it("aucune fiche sans heure n'existe", async () => {
    expect((await su.query(`SELECT count(*)::int AS n FROM observations WHERE horaire IS NULL`)).rows[0].n).toBe(0);
  });
  it("create_observation n'existe qu'avec l'heure (7 parametres)", async () => {
    const { rows } = await su.query(`SELECT pronargs FROM pg_proc WHERE proname = 'create_observation'`);
    expect(rows).toEqual([{ pronargs: 7 }]);
  });
  it("create_observation reste a app_functions_owner et executable par app_role seul (pas PUBLIC)", async () => {
    const { rows } = await su.query(`SELECT pg_get_userbyid(proowner) AS o, has_function_privilege('app_role', oid, 'EXECUTE') AS ok, proacl::text AS acl FROM pg_proc WHERE proname = 'create_observation'`);
    expect(rows[0].o).toBe("app_functions_owner");
    expect(rows[0].ok).toBe(true);
    expect(rows[0].acl).not.toMatch(/(^|[{,])=X\//);
  });
});

describe("la migration refuse de s'appliquer s'il reste une fiche sans heure, et n'en invente pas", () => {
  const r = {};
  beforeAll(async () => {
    await su.query("BEGIN");
    try {
      await su.query("SET LOCAL session_replication_role = replica"); // hors gardes de la table : on fabrique l'etat d'AVANT la migration
      await su.query("ALTER TABLE observations ALTER COLUMN horaire DROP NOT NULL");
      const u = (await su.query("INSERT INTO users (google_subject, email) VALUES ('t26-mig', 'mig@t26.test') RETURNING id")).rows[0].id;
      const unit = (await su.query("INSERT INTO units (code, name) VALUES ('T26-UNIT', 'x (test 26)') RETURNING id")).rows[0].id;
      const lvl = (await su.query("INSERT INTO levels (code, name) VALUES ('T26-L', 'x (test 26)') RETURNING id")).rows[0].id;
      const cls = (await su.query("INSERT INTO classes (unit_id, level_id, name) VALUES ($1,$2,'t26') RETURNING id", [unit, lvl])).rows[0].id;
      const t = (await su.query("INSERT INTO teachers (matricule, nom, prenom) VALUES ('FICT-T-260', 'Fictif', 'x') RETURNING id")).rows[0].id;
      const doc = JSON.parse(readFileSync("docs/referentiel/referentiel-gdgsr-v1.json", "utf8"));
      doc.version.code = "TEST-MIG26-" + Date.now();
      await su.query("SELECT publish_observation_referentiel($1::jsonb)", [JSON.stringify(doc)]);
      const v = (await su.query("SELECT id FROM observation_referentiel_versions WHERE code = $1", [doc.version.code])).rows[0].id;
      await su.query(
        `INSERT INTO observations (id, evaluateur_id, unit_id, class_id, teacher_id, discipline, mode, referentiel_version_id, date_seance)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, 'Francais', 'direct', $5, '2026-12-01')`,
        [u, unit, cls, t, v]
      );
      await su.query("SAVEPOINT avant");
      try {
        await su.query(sqlDeLaMigration());
        r.erreur = null;
      } catch (e) {
        r.erreur = e.message;
        await su.query("ROLLBACK TO SAVEPOINT avant");
      }
      r.sansHeure = (await su.query("SELECT count(*)::int AS n FROM observations WHERE horaire IS NULL")).rows[0].n;
    } finally {
      await su.query("ROLLBACK");
    }
  });
  it("la migration est refusee, avec un message qui dit quoi faire", () => expect(r.erreur).toMatch(/migration 26 refusee : 1 fiche\(s\) sans heure/));
  it("le message precise qu'aucune heure n'est inventee", () => expect(r.erreur).toMatch(/aucune heure n'est inventee/));
  it("la fiche reste sans heure : la migration n'a rien ecrit a sa place", () => expect(r.sansHeure).toBe(1));
  it("tout est annule : la contrainte est de nouveau en place", async () => {
    const { rows } = await su.query(`SELECT is_nullable FROM information_schema.columns WHERE table_name = 'observations' AND column_name = 'horaire'`);
    expect(rows).toEqual([{ is_nullable: "NO" }]);
  });
});
