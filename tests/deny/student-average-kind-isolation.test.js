/*
 * Exigence 3 du directeur de projet (2026-11-27), apres la decision sur
 * average_kind (migration 20261127000017) : un test verifie qu'aucune
 * des deux natures de moyenne (matiere, generale) ne peut etre lue par
 * un utilisateur hors de son perimetre d'unite. Meme discipline que
 * tests/deny/meta-view-exposure-isolation.test.js, mais cible
 * precisement les deux average_kind, l'un contre l'autre.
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

import { withAuthenticatedContext } from "../../src/data-access/db.ts";

let superuser;
let unitA, unitB, levelId, subjectId, classA, classB, periodA, periodB;
let userA, userNoGrant;
let subjectAvgA, subjectAvgB, generalAvgA, generalAvgB;

beforeAll(async () => {
  superuser = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await superuser.connect();

  const units = await superuser.query(
    `INSERT INTO units (code, name) VALUES ('AVGKIND-A', 'Kind Unit A'), ('AVGKIND-B', 'Kind Unit B') RETURNING id, code`
  );
  unitA = units.rows.find((r) => r.code === "AVGKIND-A").id;
  unitB = units.rows.find((r) => r.code === "AVGKIND-B").id;

  const level = await superuser.query(
    `INSERT INTO levels (code, name) VALUES ('AVGKIND-L1', 'Kind Niveau') RETURNING id`
  );
  levelId = level.rows[0].id;
  const subject = await superuser.query(
    `INSERT INTO subjects (code, name) VALUES ('AVGKIND-S1', 'Kind Matiere') RETURNING id`
  );
  subjectId = subject.rows[0].id;

  const classes = await superuser.query(
    `INSERT INTO classes (unit_id, level_id, name) VALUES ($1, $3, 'Kind Classe A'), ($2, $3, 'Kind Classe B') RETURNING id, unit_id`,
    [unitA, unitB, levelId]
  );
  classA = classes.rows.find((r) => r.unit_id === unitA).id;
  classB = classes.rows.find((r) => r.unit_id === unitB).id;

  const periods = await superuser.query(
    `INSERT INTO periods (unit_id, code, label) VALUES ($1, 'AVGKIND-P', 'Kind Periode A'), ($2, 'AVGKIND-P', 'Kind Periode B') RETURNING id, unit_id`,
    [unitA, unitB]
  );
  periodA = periods.rows.find((r) => r.unit_id === unitA).id;
  periodB = periods.rows.find((r) => r.unit_id === unitB).id;

  const averages = await superuser.query(
    `INSERT INTO student_averages (student_code, unit_id, class_id, subject_id, period_id, average_value, school_year, average_kind)
     VALUES
       (gen_random_uuid(), $1, $3, $5, $6, 14, '2025-2026', 'subject'),
       (gen_random_uuid(), $2, $4, $5, $7, 11, '2025-2026', 'subject'),
       (gen_random_uuid(), $1, $3, NULL, $6, 15, '2025-2026', 'general'),
       (gen_random_uuid(), $2, $4, NULL, $7, 9, '2025-2026', 'general')
     RETURNING id, unit_id, average_kind`,
    [unitA, unitB, classA, classB, subjectId, periodA, periodB]
  );
  subjectAvgA = averages.rows.find((r) => r.unit_id === unitA && r.average_kind === "subject").id;
  subjectAvgB = averages.rows.find((r) => r.unit_id === unitB && r.average_kind === "subject").id;
  generalAvgA = averages.rows.find((r) => r.unit_id === unitA && r.average_kind === "general").id;
  generalAvgB = averages.rows.find((r) => r.unit_id === unitB && r.average_kind === "general").id;

  const users = await superuser.query(
    `INSERT INTO users (google_subject, email) VALUES ('avgkind-a', 'a@avgkind.test'), ('avgkind-none', 'none@avgkind.test') RETURNING id, google_subject`
  );
  userA = users.rows.find((r) => r.google_subject === "avgkind-a").id;
  userNoGrant = users.rows.find((r) => r.google_subject === "avgkind-none").id;

  await superuser.query(`INSERT INTO user_unit_grants (user_id, unit_id) VALUES ($1, $2)`, [userA, unitA]);
});

afterAll(async () => {
  await superuser.query(`DELETE FROM user_unit_grants WHERE user_id IN ($1, $2)`, [userA, userNoGrant]);
  await superuser.query(`DELETE FROM users WHERE id IN ($1, $2)`, [userA, userNoGrant]);
  await superuser.query(`DELETE FROM student_averages WHERE unit_id IN ($1, $2)`, [unitA, unitB]);
  await superuser.query(`DELETE FROM classes WHERE unit_id IN ($1, $2)`, [unitA, unitB]);
  await superuser.query(`DELETE FROM periods WHERE unit_id IN ($1, $2)`, [unitA, unitB]);
  await superuser.query(`DELETE FROM subjects WHERE id = $1`, [subjectId]);
  await superuser.query(`DELETE FROM levels WHERE id = $1`, [levelId]);
  await superuser.query(`DELETE FROM units WHERE id IN ($1, $2)`, [unitA, unitB]);
  await superuser.end();
});

describe("Isolation par unite - les deux natures de moyenne, l'une contre l'autre (exigence 3)", () => {
  it("un utilisateur SANS grant ne voit AUCUNE moyenne, ni 'subject' ni 'general', d'aucune unite", async () => {
    const visible = await withAuthenticatedContext(userNoGrant, async (c) => {
      const { rows } = await c.query(`SELECT id, average_kind FROM v_student_averages`);
      return rows;
    });
    expect(visible).toEqual([]);
  });

  describe("un utilisateur avec grant SEULEMENT sur l'unite A voit les deux natures de A, aucune de B", () => {
    let visible;
    beforeAll(async () => {
      visible = await withAuthenticatedContext(userA, async (c) => (await c.query(`SELECT id, average_kind FROM v_student_averages ORDER BY average_kind`)).rows);
    });
    it("voit exactement les deux moyennes de A", () => expect(visible.map((r) => r.id).sort()).toEqual([subjectAvgA, generalAvgA].sort()));
    it("voit les deux natures (matiere et generale)", () => expect(new Set(visible.map((r) => r.average_kind))).toEqual(new Set(["subject", "general"])));
    it("ne voit pas la moyenne de matiere de B", () => expect(visible.map((r) => r.id)).not.toContain(subjectAvgB));
    it("ne voit pas la moyenne generale de B", () => expect(visible.map((r) => r.id)).not.toContain(generalAvgB));
  });

  it("acces direct a la table de base (hors vue) refuse pour app_role, quelle que soit la nature de la ligne visee", async () => {
    const appRole = new Client({ connectionString: process.env.APP_ROLE_DATABASE_URL });
    await appRole.connect();
    try {
      await expect(appRole.query(`SELECT * FROM student_averages WHERE id = $1`, [subjectAvgA])).rejects.toThrow(
        /permission denied/i
      );
      await expect(appRole.query(`SELECT * FROM student_averages WHERE id = $1`, [generalAvgA])).rejects.toThrow(
        /permission denied/i
      );
    } finally {
      await appRole.end();
    }
  });
});
