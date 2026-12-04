/*
 * Controle manquant identifie dans docs/phase2/notes-phase2.md (section 0.1.d) :
 * aucun test ne garantissait qu'une FUTURE vue exposee a app_role applique
 * bien le filtre par unite. Ce fichier le construit.
 *
 * Detection (pas de liste ecrite a la main) : part des droits REELS de
 * app_role dans le catalogue systeme (has_table_privilege), donc une vue
 * ajoutee demain et GRANTee par erreur est vue sans que personne n'y pense.
 *
 * Deux approches pour le critere de conformite ont ete evaluees :
 *   A. Structurelle (lire pg_get_viewdef / verifier que la definition
 *      reference app_current_unit_ids()) - rejetee : un motif de texte
 *      ne prouve rien sur le comportement reel, et peut etre contourne
 *      par une ecriture SQL equivalente mais differente.
 *   B. Fonctionnelle (retenue) - inserer des lignes dans deux unites (ou
 *      deux identites) distinctes, interroger la vue via app_role avec un
 *      contexte pose sur un seul cote, verifier qu'aucune ligne de l'autre
 *      cote n'apparait. Prouve le comportement, pas l'intention. Limite
 *      assumee : ne couvre que les chemins reellement executes par ce
 *      test (voir docs/phase2/notes-phase2.md section 0.1.c pour les
 *      risques non couverts, ex. vues materialisees).
 *
 * Trois categories DECLAREES, versionnees et justifiees - pas deux. En
 * classifiant les 11 vues reelles, v_my_unit_grants a revele un cas que
 * la consigne initiale (colonne unit_id => teste par contexte d'unite,
 * sinon doit etre globale) ne prevoyait pas : cette vue A une colonne
 * unit_id, mais n'est PAS filtree par app.current_unit_ids - sa policy
 * reelle (self_only sur user_unit_grants) filtre par app.current_user_id.
 * Un critere "colonne unit_id presente => doit passer le test de contexte
 * d'unite" aurait fait echouer cette vue a tort. D'ou une 3e categorie,
 * testee avec le mecanisme d'isolation qui s'applique reellement a elle.
 *
 * Toute vue exposee a app_role et absente des trois listes fait echouer
 * le test - fermeture par defaut, pas par omission.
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

// unit_id present, isolation via app.current_unit_ids (policy unit_isolation_select).
const UNIT_SCOPED_VIEWS = new Set(["v_classes", "v_periods", "v_grades", "v_student_averages", "v_teacher_assignments"]);

// Isolation par identite (policy self_only), pas par unite. v_my_unit_grants a
// une colonne unit_id mais ce n'est pas le mecanisme qui la protege.
const IDENTITY_SCOPED_VIEWS = new Set(["v_my_profile", "v_my_unit_grants", "v_my_roles"]);

// Visibilite conditionnee par un ROLE (administrateur fonctionnel central : tout ; autre : enseignants affectes
// dans son perimetre) - ni unit_id, ni identite. Teste dans tests/deny/roles-teachers-assignments.test.js.
const ROLE_GATED_VIEWS = new Set(["v_teachers", "v_observations"]); // v_observations : auteur, OU (direction pedagogique / cellule centrale ET unite dans le perimetre) ; teste dans tests/deny/observations.test.js

// Aucune donnee individualisee par eleve/unite. Justification par vue :
const GLOBAL_VIEWS = new Set([
  "v_units", // referentiel global (la liste des unites elle-meme)
  "v_levels", // referentiel global
  "v_subjects", // referentiel global
  "v_support_signal_config", // config pedagogique, table sans RLS (migration 5 : aucun ENABLE ROW LEVEL SECURITY), aucune colonne unit_id
  "v_latest_successful_etl_run", // agregat de fraicheur par "scope" (texte libre), aucune colonne unit_id, aucune ligne individualisee
]);

let superuser;

beforeAll(async () => {
  superuser = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await superuser.connect();
});

afterAll(async () => {
  await superuser.end();
});

async function getViewsExposedToAppRole() {
  const { rows } = await superuser.query(`
    SELECT c.relname AS view_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'v'
      AND n.nspname = 'public'
      AND has_table_privilege('app_role', c.oid, 'SELECT')
    ORDER BY 1
  `);
  return rows.map((r) => r.view_name);
}

/*
 * Extension Phase 3 : avant find_or_create_user (migration 10), app_role
 * n'avait EXECUTE sur aucune fonction - ce controle n'avait donc rien a
 * verifier. Meme methode de detection (droits reels, pas une liste ecrite
 * a la main) appliquee aux fonctions : has_function_privilege.
 */
async function getFunctionsExposedToAppRole() {
  const { rows } = await superuser.query(`
    SELECT p.proname AS function_name
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND has_function_privilege('app_role', p.oid, 'EXECUTE')
    ORDER BY 1
  `);
  return rows.map((r) => r.function_name);
}

// Justification par fonction - toute fonction exposee et absente d'ici fait
// echouer le test (meme fermeture par defaut que pour les vues).
const EXPOSED_FUNCTIONS = new Set([
  "app_current_unit_ids", // STABLE, lit uniquement le GUC transaction-locale app.current_unit_ids, aucun acces table
  "app_current_user_id", // STABLE, idem pour app.current_user_id
  "resolve_import_unit", // SECURITY DEFINER (migration 18), STABLE : libelle d'unite du canevas -> units.id, NULL si inconnu OU hors perimetre (meme valeur) ; teste dans tests/deny/import-unit-aliases.test.js
  "preview_assignment_import", // SECURITY DEFINER (migration 19) : controle ELLE-MEME le role admin central (42501 sinon), aucune ecriture ; teste dans roles-teachers-assignments.test.js
  "apply_assignment_import", // SECURITY DEFINER (migration 19) : idem, ecriture tout-ou-rien + journal ; teste dans roles-teachers-assignments.test.js
  "load_teacher_referentiel", // SECURITY DEFINER (migration 19) : idem, charge le referentiel enseignants ; teste dans roles-teachers-assignments.test.js
  "set_teacher_end_date", // SECURITY DEFINER (migration 19) : desactive/reactive un enseignant (jamais de suppression), controle le role admin central ; teste dans roles-teachers-assignments.test.js
  "get_observation_referentiel", // SECURITY DEFINER (migration 20), STABLE : lit le referentiel d'observation (non lie a une unite, identique pour toutes) ; utilisateur authentifie requis (42501 sinon) ; teste dans tests/deny/observation-referentiel.test.js
  "create_observation", // SECURITY DEFINER (migration 21) : controle ELLE-MEME identite, role, perimetre et statut ; teste dans tests/deny/observations.test.js
  "save_observation", // SECURITY DEFINER (migration 21) : controle ELLE-MEME identite, role, perimetre et statut ; teste dans tests/deny/observations.test.js
  "submit_observation", // SECURITY DEFINER (migration 21) : controle ELLE-MEME identite, role, perimetre et statut ; teste dans tests/deny/observations.test.js
  "request_observation_reopening", // SECURITY DEFINER (migration 21) : controle ELLE-MEME identite, role, perimetre et statut ; teste dans tests/deny/observations.test.js
  "decide_observation_reopening", // SECURITY DEFINER (migration 21) : controle ELLE-MEME identite, role, perimetre et statut ; teste dans tests/deny/observations.test.js
  "find_or_create_user", // SECURITY DEFINER, perimetre teste en detail dans tests/deny/find-or-create-user.test.js (cree/retrouve par google_subject exact, ne touche jamais user_unit_grants)
]);

async function appRoleQuery(setupSql, sql, params) {
  const appRole = new Client({ connectionString: process.env.APP_ROLE_DATABASE_URL });
  await appRole.connect();
  try {
    await appRole.query("BEGIN");
    if (setupSql) await appRole.query(setupSql);
    const { rows } = await appRole.query(sql, params);
    await appRole.query("COMMIT");
    return rows;
  } finally {
    await appRole.end();
  }
}

/*
 * Verification fonctionnelle generique pour une vue unit-scoped : pose le
 * contexte sur unitA seule, et exige qu'aucune ligne dont id=idB
 * n'apparaisse. Utilisee a la fois sur les vraies vues et sur la vue
 * fautive ci-dessous - c'est le MEME code qui doit distinguer les deux.
 */
async function assertUnitIsolation(viewName, idA, idB, unitA) {
  const rows = await appRoleQuery(
    `SET LOCAL app.current_unit_ids = '${unitA}'`,
    `SELECT id, unit_id FROM ${viewName} WHERE id IN ($1, $2)`,
    [idA, idB]
  );
  // Egalite stricte, pas seulement "idB absent" : un resultat VIDE (contexte
  // casse, fixture non chargee) ne doit pas passer ce test par defaut - idA
  // doit etre reellement present.
  expect(rows.map((r) => r.id)).toEqual([idA]);
}

/*
 * Verification fonctionnelle generique pour une vue identity-scoped : pose
 * app.current_user_id successivement sur idA puis idB, et exige dans
 * chaque sens que seule la ligne de l'identite posee apparaisse - jamais
 * celle de l'autre. Meme methode que assertUnitIsolation (fonctionnelle,
 * pas une simple declaration), demandee explicitement pour la categorie
 * self_only.
 */
async function assertIdentityIsolation(viewName, selectCol, idA, idB) {
  const rowsAsA = await appRoleQuery(
    `SET LOCAL app.current_user_id = '${idA}'`,
    `SELECT ${selectCol} FROM ${viewName} WHERE ${selectCol} IN ($1, $2)`,
    [idA, idB]
  );
  expect(rowsAsA.map((r) => r[selectCol])).toEqual([idA]);

  const rowsAsB = await appRoleQuery(
    `SET LOCAL app.current_user_id = '${idB}'`,
    `SELECT ${selectCol} FROM ${viewName} WHERE ${selectCol} IN ($1, $2)`,
    [idA, idB]
  );
  expect(rowsAsB.map((r) => r[selectCol])).toEqual([idB]);
}

/*
 * Ces deux objets sont le seul endroit ou une vue declaree dans
 * UNIT_SCOPED_VIEWS / IDENTITY_SCOPED_VIEWS doit fournir sa fixture. Les
 * tests fonctionnels ci-dessous sont GENERES depuis les Sets declares, pas
 * ecrits a la main par vue - une vue ajoutee a l'un des deux Sets sans
 * entree ici fait echouer explicitement son test (throw), jamais passer
 * silencieusement sans couverture.
 */
const unitScopedFixtures = {};
const identityScopedFixtures = {};

describe("Meta-test : toute vue exposee a app_role est classifiee et verifiee", () => {
  let unitA, unitB, levelId, subjectId, classA, classB, periodA, periodB;
  let gradeA, gradeB, avgA, avgB;
  let userA, userB, teacherA, teacherB, assignA, assignB;

  beforeAll(async () => {
    const units = await superuser.query(
      `INSERT INTO units (code, name) VALUES ('MA', 'Meta A'), ('MB', 'Meta B') RETURNING id, code`
    );
    unitA = units.rows.find((r) => r.code === "MA").id;
    unitB = units.rows.find((r) => r.code === "MB").id;

    const level = await superuser.query(
      `INSERT INTO levels (code, name) VALUES ('ML1', 'Meta Niveau 1') RETURNING id`
    );
    levelId = level.rows[0].id;

    const subject = await superuser.query(
      `INSERT INTO subjects (code, name) VALUES ('MS1', 'Meta Matiere 1') RETURNING id`
    );
    subjectId = subject.rows[0].id;

    const classes = await superuser.query(
      `INSERT INTO classes (unit_id, level_id, name) VALUES ($1, $3, 'Meta Classe A'), ($2, $3, 'Meta Classe B') RETURNING id, unit_id`,
      [unitA, unitB, levelId]
    );
    classA = classes.rows.find((r) => r.unit_id === unitA).id;
    classB = classes.rows.find((r) => r.unit_id === unitB).id;

    const periods = await superuser.query(
      `INSERT INTO periods (unit_id, code, label) VALUES ($1, 'MP', 'Meta Periode A'), ($2, 'MP', 'Meta Periode B') RETURNING id, unit_id`,
      [unitA, unitB]
    );
    periodA = periods.rows.find((r) => r.unit_id === unitA).id;
    periodB = periods.rows.find((r) => r.unit_id === unitB).id;

    const grades = await superuser.query(
      `INSERT INTO grades (student_code, unit_id, class_id, subject_id, period_id, grade_value, grade_scale, school_year)
       VALUES (gen_random_uuid(), $1, $3, $5, $6, 15, 20, '2025-2026'),
              (gen_random_uuid(), $2, $4, $5, $7, 12, 20, '2025-2026')
       RETURNING id, unit_id`,
      [unitA, unitB, classA, classB, subjectId, periodA, periodB]
    );
    gradeA = grades.rows.find((r) => r.unit_id === unitA).id;
    gradeB = grades.rows.find((r) => r.unit_id === unitB).id;

    const avgs = await superuser.query(
      `INSERT INTO student_averages (student_code, unit_id, class_id, subject_id, period_id, average_value, school_year, average_kind)
       VALUES (gen_random_uuid(), $1, $3, $5, $6, 14, '2025-2026', 'subject'),
              (gen_random_uuid(), $2, $4, $5, $7, 11, '2025-2026', 'subject')
       RETURNING id, unit_id`,
      [unitA, unitB, classA, classB, subjectId, periodA, periodB]
    );
    avgA = avgs.rows.find((r) => r.unit_id === unitA).id;
    avgB = avgs.rows.find((r) => r.unit_id === unitB).id;

    const users = await superuser.query(
      `INSERT INTO users (google_subject, email) VALUES ('meta-a', 'a@meta.test'), ('meta-b', 'b@meta.test') RETURNING id, google_subject`
    );
    userA = users.rows.find((r) => r.google_subject === "meta-a").id;
    userB = users.rows.find((r) => r.google_subject === "meta-b").id;

    await superuser.query(
      `INSERT INTO user_unit_grants (user_id, unit_id) VALUES ($1, $3), ($2, $4)`,
      [userA, userB, unitA, unitB]
    );

    await superuser.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin_fonctionnel_central'), ($2, 'admin_fonctionnel_central')`,
      [userA, userB]
    );
    const teachers = await superuser.query(
      `INSERT INTO teachers (matricule, nom, prenom) VALUES ('FICT-META-TA', 'Meta', 'A'), ('FICT-META-TB', 'Meta', 'B') RETURNING id, matricule`
    );
    teacherA = teachers.rows.find((r) => r.matricule === "FICT-META-TA").id;
    teacherB = teachers.rows.find((r) => r.matricule === "FICT-META-TB").id;
    const assigns = await superuser.query(
      `INSERT INTO teacher_assignments (unit_id, teacher_id, class_id, discipline, school_year, date_debut)
       VALUES ($1, $3, $5, 'Francais', '2026-2027', '2026-09-07'), ($2, $4, $6, 'Francais', '2026-2027', '2026-09-07')
       RETURNING id, unit_id`,
      [unitA, unitB, teacherA, teacherB, classA, classB]
    );
    assignA = assigns.rows.find((r) => r.unit_id === unitA).id;
    assignB = assigns.rows.find((r) => r.unit_id === unitB).id;

    unitScopedFixtures.v_teacher_assignments = { idA: assignA, idB: assignB };
    identityScopedFixtures.v_my_roles = { selectCol: "user_id", idA: userA, idB: userB };
    unitScopedFixtures.v_classes = { idA: classA, idB: classB };
    unitScopedFixtures.v_periods = { idA: periodA, idB: periodB };
    unitScopedFixtures.v_grades = { idA: gradeA, idB: gradeB };
    unitScopedFixtures.v_student_averages = { idA: avgA, idB: avgB };

    identityScopedFixtures.v_my_profile = { selectCol: "id", idA: userA, idB: userB };
    identityScopedFixtures.v_my_unit_grants = { selectCol: "user_id", idA: userA, idB: userB };
  });

  afterAll(async () => {
    await superuser.query(`DELETE FROM teacher_assignments WHERE id IN ($1, $2)`, [assignA, assignB]);
    // les enseignants ne se suppriment jamais (trigger) : nettoyage de test hors triggers
    await superuser.query("BEGIN");
    await superuser.query("SET LOCAL session_replication_role = replica");
    await superuser.query(`DELETE FROM teachers WHERE id IN ($1, $2)`, [teacherA, teacherB]);
    await superuser.query("COMMIT");
    await superuser.query(`DELETE FROM user_roles WHERE user_id IN ($1, $2)`, [userA, userB]);
    await superuser.query(`DELETE FROM user_unit_grants WHERE user_id IN ($1, $2)`, [userA, userB]);
    await superuser.query(`DELETE FROM users WHERE id IN ($1, $2)`, [userA, userB]);
    await superuser.query(`DELETE FROM student_averages WHERE id IN ($1, $2)`, [avgA, avgB]);
    await superuser.query(`DELETE FROM grades WHERE id IN ($1, $2)`, [gradeA, gradeB]);
    await superuser.query(`DELETE FROM periods WHERE id IN ($1, $2)`, [periodA, periodB]);
    await superuser.query(`DELETE FROM classes WHERE id IN ($1, $2)`, [classA, classB]);
    await superuser.query(`DELETE FROM subjects WHERE id = $1`, [subjectId]);
    await superuser.query(`DELETE FROM levels WHERE id = $1`, [levelId]);
    await superuser.query(`DELETE FROM units WHERE id IN ($1, $2)`, [unitA, unitB]);
  });

  it("toute vue exposee a app_role appartient a exactement une categorie declaree", async () => {
    const exposed = await getViewsExposedToAppRole();
    const unclassified = exposed.filter(
      (v) => !UNIT_SCOPED_VIEWS.has(v) && !IDENTITY_SCOPED_VIEWS.has(v) && !GLOBAL_VIEWS.has(v) && !ROLE_GATED_VIEWS.has(v)
    );
    expect(unclassified).toEqual([]);
  });

  it("aucune vue declaree n'est obsolete (stale) : toutes les 3 listes ne contiennent que des vues reellement exposees", async () => {
    const exposed = new Set(await getViewsExposedToAppRole());
    const declared = [...UNIT_SCOPED_VIEWS, ...IDENTITY_SCOPED_VIEWS, ...GLOBAL_VIEWS, ...ROLE_GATED_VIEWS];
    const stale = declared.filter((v) => !exposed.has(v));
    expect(stale).toEqual([]);
  });

  it("toute fonction executable par app_role appartient a EXPOSED_FUNCTIONS (meme fermeture par defaut que pour les vues)", async () => {
    const exposed = await getFunctionsExposedToAppRole();
    const unclassified = exposed.filter((f) => !EXPOSED_FUNCTIONS.has(f));
    expect(unclassified).toEqual([]);
  });

  it("aucune fonction declaree n'est obsolete : EXPOSED_FUNCTIONS ne contient que des fonctions reellement executables par app_role", async () => {
    const exposed = new Set(await getFunctionsExposedToAppRole());
    const stale = [...EXPOSED_FUNCTIONS].filter((f) => !exposed.has(f));
    expect(stale).toEqual([]);
  });

  for (const viewName of UNIT_SCOPED_VIEWS) {
    it(`${viewName} isole par unite (test genere depuis UNIT_SCOPED_VIEWS)`, async () => {
      const fixture = unitScopedFixtures[viewName];
      if (!fixture) {
        throw new Error(
          `${viewName} est declaree dans UNIT_SCOPED_VIEWS mais aucune fixture n'a ete enregistree dans unitScopedFixtures - couverture manquante, pas seulement declaration manquante.`
        );
      }
      await assertUnitIsolation(viewName, fixture.idA, fixture.idB, unitA);
    });
  }

  for (const viewName of IDENTITY_SCOPED_VIEWS) {
    it(`${viewName} isole par identite dans les deux sens (test genere depuis IDENTITY_SCOPED_VIEWS)`, async () => {
      const fixture = identityScopedFixtures[viewName];
      if (!fixture) {
        throw new Error(
          `${viewName} est declaree dans IDENTITY_SCOPED_VIEWS mais aucune fixture n'a ete enregistree dans identityScopedFixtures - couverture manquante, pas seulement declaration manquante.`
        );
      }
      await assertIdentityIsolation(viewName, fixture.selectCol, fixture.idA, fixture.idB);
    });
  }

  it("vues declarees globales n'ont reellement aucune colonne unit_id (la declaration elle-meme est verifiee, pas juste lue)", async () => {
    for (const viewName of GLOBAL_VIEWS) {
      const { rows } = await superuser.query(
        `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'unit_id'`,
        [viewName]
      );
      expect(rows, `${viewName} est declaree GLOBAL_VIEWS mais possede une colonne unit_id`).toEqual([]);
    }
  });

  it("v_my_unit_grants isole par identite : un contexte d'unite pointant vers l'AUTRE unite ne fait pas fuiter la ligne de B", async () => {
    // Piege deliberement pose : app.current_unit_ids = unitB (pas unitA),
    // pour prouver que ce n'est PAS ce qui protege cette vue.
    const rows = await appRoleQuery(
      `SET LOCAL app.current_user_id = '${userA}'; SET LOCAL app.current_unit_ids = '${unitB}'`,
      `SELECT user_id, unit_id FROM v_my_unit_grants WHERE user_id IN ($1, $2)`,
      [userA, userB]
    );
    expect(rows.map((r) => r.user_id)).toEqual([userA]);
  });

  it("vues globales declarees : lisibles par app_role sans aucun contexte pose", async () => {
    for (const viewName of GLOBAL_VIEWS) {
      const rows = await appRoleQuery(null, `SELECT 1 FROM ${viewName} LIMIT 1`, []);
      // Pas d'assertion sur le contenu (certaines sont vides par design,
      // ex. v_support_signal_config tant qu'aucun seuil n'est valide) -
      // seulement que la lecture ne leve pas d'erreur de permission.
      expect(Array.isArray(rows)).toBe(true);
    }
  });

  it("preuve d'echec : une vue fautive (DEFINER = superutilisateur, BYPASSRLS) echappe au filtre, et le test generique le detecte", async () => {
    await superuser.query(`CREATE VIEW v_fautive_classes AS SELECT id, unit_id, name FROM classes`);
    await superuser.query(`GRANT SELECT ON v_fautive_classes TO app_role`);
    try {
      // 1. La detection par droits reels la voit, sans qu'on l'ait ecrite nulle part.
      const exposed = await getViewsExposedToAppRole();
      expect(exposed).toContain("v_fautive_classes");

      // 2. Non declaree dans aucune des 3 listes => le test de couverture
      //    globale (premier test ci-dessus) la ferait echouer. On le
      //    revalide ici isolement pour un message explicite.
      const isDeclared =
        UNIT_SCOPED_VIEWS.has("v_fautive_classes") ||
        IDENTITY_SCOPED_VIEWS.has("v_fautive_classes") ||
        GLOBAL_VIEWS.has("v_fautive_classes");
      expect(isDeclared).toBe(false);

      // 3. Le critere FONCTIONNEL lui-meme la detecte aussi, independamment
      //    de la classification : interrogee comme si elle etait
      //    unit-scoped (ce que sa colonne unit_id suggererait a tort),
      //    elle laisse fuiter la ligne de l'unite B malgre un contexte
      //    pose sur l'unite A seule - parce qu'elle est DEFINER-style sous
      //    le superutilisateur, qui a BYPASSRLS, donc FORCE ROW LEVEL
      //    SECURITY sur classes ne s'applique pas du tout a cette vue.
      let caught;
      try {
        await assertUnitIsolation("v_fautive_classes", classA, classB, unitA);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeDefined();
      expect(caught.message).toMatch(/expected .* to (deeply equal|strictly equal)/i);
    } finally {
      await superuser.query(`REVOKE SELECT ON v_fautive_classes FROM app_role`);
      await superuser.query(`DROP VIEW v_fautive_classes`);
    }
  });
});
