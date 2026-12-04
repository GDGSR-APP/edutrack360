/*
 * Module A, etape 4 - roles, referentiel des enseignants, affectations (migration 19).
 * Toutes les donnees sont FICTIVES (matricules FICT-*, noms generiques).
 *
 * Decisions du directeur de projet verifiees ici : role distinct du perimetre ; fonctions reservees a
 * l'administrateur fonctionnel central ; l'import ne cree jamais d'enseignant (option A) ; TOUT OU RIEN ;
 * regle 4 (hors perimetre == inconnu) sans cas particulier ; cle naturelle matricule+classe+discipline+annee ;
 * un motif de quarantaine par anomalie, avec numero de ligne.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });

const MSG_MATRICULE_INCONNU =
  "matricule absent du référentiel enseignants, faire mettre à jour le référentiel avant de relancer";

let su;
let admin, directeur, nobody; // users.id
let uA, uB, uC; // units : A et B dans le perimetre de l'admin, C hors perimetre
let levelId;
const createdUnits = [];
const LIB = {
  A: "ECOLE BENGUERIR_PRIMAIRE",
  B: "ECOLE BENGUERIR_COLLEGE",
  C: "ECOLE SAFI_PRIMAIRE",
};

const ligne = (n, o = {}) => ({
  ligne: n,
  annee: "2026-2027",
  unite: LIB.A,
  matricule: "FICT-T-001",
  nom: "Fictif",
  prenom: "Enseignant",
  discipline: "Francais",
  niveau: "6AP",
  classe: "6AP-A",
  date_debut: "2026-09-07",
  date_fin: "",
  ...o,
});

/** Execute des requetes en tant qu'app_role avec un contexte (utilisateur + unites). */
async function asApp(userId, unitIds, fn) {
  const c = new Client({ connectionString: process.env.APP_ROLE_DATABASE_URL });
  await c.connect();
  try {
    await c.query("BEGIN");
    if (userId) await c.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    if (unitIds) await c.query("SELECT set_config('app.current_unit_ids', $1, true)", [unitIds.join(",")]);
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}
const call = (userId, unitIds, sql, params) => asApp(userId, unitIds, async (c) => (await c.query(sql, params)).rows);
const preview = (userId, unitIds, rows) =>
  call(userId, unitIds, "SELECT preview_assignment_import($1::jsonb) AS r", [JSON.stringify(rows)]).then((r) => r[0].r);
const apply = (userId, unitIds, rows, sha = "sha-test") =>
  call(userId, unitIds, "SELECT apply_assignment_import($1::jsonb, $2) AS r", [JSON.stringify(rows), sha]).then((r) => r[0].r);
const loadRef = (userId, unitIds, rows) =>
  call(userId, unitIds, "SELECT load_teacher_referentiel($1::jsonb) AS r", [JSON.stringify(rows)]).then((r) => r[0].r);

const ADMIN_SCOPE = () => [uA, uB];
const motifs = (rapport) => rapport.quarantaine.map((q) => `${q.ligne}:${q.motif}`);
const nbAffectations = async () => (await su.query("SELECT count(*)::int n FROM teacher_assignments")).rows[0].n;

const REF = [
  { matricule: "FICT-T-001", nom: "Fictif 001", prenom: "Enseignant", emploi: "Enseignant", discipline: "Francais", code_discipline: "FR", site: "BENGUERIR", cycle: "PRIMAIRE" },
  { matricule: "FICT-T-002", nom: "Fictif 002", prenom: "Enseignant", emploi: "Enseignant", discipline: "Mathematiques", code_discipline: "MA", site: "BENGUERIR", cycle: "COLLEGE" },
  { matricule: "FICT-T-003", nom: "Fictif 003", prenom: "Enseignant", emploi: "Enseignant", discipline: "Arabe", code_discipline: "AR", site: "BENGUERIR", cycle: "PRIMAIRE" },
];

beforeAll(async () => {
  su = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await su.connect();
  const mk = async (code) => {
    const ins = await su.query("INSERT INTO units (code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING RETURNING id", [code, code + " (test 19)"]);
    if (ins.rowCount) createdUnits.push(ins.rows[0].id);
    return (await su.query("SELECT id FROM units WHERE code = $1", [code])).rows[0].id;
  };
  uA = await mk("BENGUERIR-PRIMAIRE");
  uB = await mk("BENGUERIR-COLLEGE");
  uC = await mk("SAFI-PRIMAIRE");
  levelId = (await su.query("INSERT INTO levels (code, name) VALUES ('T19-L', 'Niveau test 19') RETURNING id")).rows[0].id;
  await su.query("DELETE FROM import_unit_aliases WHERE unit_id = ANY($1)", [[uA, uB, uC]]);
  await su.query(
    "INSERT INTO import_unit_aliases (alias_raw, unit_id, source) VALUES ($1,$4,'canevas'), ($2,$5,'canevas'), ($3,$6,'canevas')",
    [LIB.A, LIB.B, LIB.C, uA, uB, uC]
  );
  await su.query(
    `INSERT INTO classes (unit_id, level_id, name) VALUES ($1,$4,'6AP-A'), ($1,$4,'6AP-B'), ($2,$4,'1AC-A'), ($3,$4,'6AP-A')`,
    [uA, uB, uC, levelId]
  );
  const us = await su.query(
    `INSERT INTO users (google_subject, email) VALUES ('t19-admin','admin@t19.test'), ('t19-dir','dir@t19.test'), ('t19-none','none@t19.test') RETURNING id, google_subject`
  );
  const id = (s) => us.rows.find((r) => r.google_subject === s).id;
  admin = id("t19-admin");
  directeur = id("t19-dir");
  nobody = id("t19-none");
  await su.query("INSERT INTO user_unit_grants (user_id, unit_id) VALUES ($1,$3), ($1,$4), ($2,$3)", [admin, directeur, uA, uB]);
  await su.query("SELECT grant_user_role($1, 'admin_fonctionnel_central', $1)", [admin]);
});

beforeEach(async () => {
  await su.query("DELETE FROM teacher_assignments");
  await su.query("DELETE FROM assignment_import_log");
  await su.query("DELETE FROM teachers WHERE matricule LIKE 'FICT-%'");
  await loadRef(admin, ADMIN_SCOPE(), REF);
});

afterAll(async () => {
  await su.query("DELETE FROM teacher_assignments");
  await su.query("DELETE FROM assignment_import_log");
  await su.query("DELETE FROM teachers WHERE matricule LIKE 'FICT-%'");
  const mine = [admin, directeur, nobody];
  await su.query("DELETE FROM role_audit_log WHERE user_id = ANY($1)", [mine]);
  await su.query("DELETE FROM user_roles WHERE user_id = ANY($1)", [mine]);
  await su.query("DELETE FROM user_unit_grants WHERE user_id = ANY($1)", [mine]);
  await su.query("DELETE FROM users WHERE id = ANY($1)", [mine]);
  await su.query("DELETE FROM classes WHERE level_id = $1", [levelId]);
  await su.query("DELETE FROM levels WHERE id = $1", [levelId]);
  await su.query("DELETE FROM import_unit_aliases WHERE unit_id = ANY($1)", [[uA, uB, uC]]);
  if (createdUnits.length) await su.query("DELETE FROM units WHERE id = ANY($1)", [createdUnits]);
  await su.end();
});

describe("role : distinct du perimetre, reserve a l'administrateur fonctionnel central", () => {
  it("le directeur (perimetre sur A, sans role) est refuse sur les trois fonctions (42501)", async () => {
    await expect(preview(directeur, [uA], [ligne(8)])).rejects.toMatchObject({ code: "42501" });
    await expect(apply(directeur, [uA], [ligne(8)])).rejects.toMatchObject({ code: "42501" });
    await expect(loadRef(directeur, [uA], REF)).rejects.toMatchObject({ code: "42501" });
    expect(await nbAffectations()).toBe(0);
  });

  it("avoir le meme perimetre que l'administrateur ne donne PAS le role", async () => {
    await su.query("INSERT INTO user_unit_grants (user_id, unit_id) VALUES ($1,$2), ($1,$3)", [nobody, uA, uB]);
    try {
      await expect(preview(nobody, ADMIN_SCOPE(), [ligne(8)])).rejects.toMatchObject({ code: "42501" });
    } finally {
      await su.query("DELETE FROM user_unit_grants WHERE user_id = $1", [nobody]);
    }
  });

  it("sans contexte utilisateur : refuse (pas d'identite => pas de role)", async () => {
    await expect(preview(null, ADMIN_SCOPE(), [ligne(8)])).rejects.toMatchObject({ code: "42501" });
  });

  it("l'administrateur central passe", async () => {
    const r = await preview(admin, ADMIN_SCOPE(), [ligne(8)]);
    expect(r.quarantaine).toEqual([]);
  });

  it("v_my_roles ne montre que MON role", async () => {
    expect((await call(admin, null, "SELECT user_id FROM v_my_roles")).map((r) => r.user_id)).toEqual([admin]);
    expect(await call(directeur, null, "SELECT user_id FROM v_my_roles")).toEqual([]);
  });

  it("TEMOIN : un controle de role neutralise (toujours vrai) laisserait passer le directeur - le test 'refuse' peut donc echouer", async () => {
    await su.query("BEGIN");
    try {
      await su.query(
        "CREATE OR REPLACE FUNCTION public.app_is_central_admin() RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT true $$"
      );
      // le meme appel que dans le premier test, sous le meme contexte que le directeur : il n'est plus refuse
      await su.query("SELECT set_config('app.current_user_id', $1, true)", [directeur]);
      await su.query("SELECT set_config('app.current_unit_ids', $1, true)", [uA]);
      const { rows } = await su.query("SELECT public.preview_assignment_import($1::jsonb) AS r", [JSON.stringify([ligne(8)])]);
      expect(rows[0].r.lignes).toBe(1);
    } finally {
      await su.query("ROLLBACK");
    }
    await expect(preview(directeur, [uA], [ligne(8)])).rejects.toMatchObject({ code: "42501" });
  });
});

describe("A1 : app_role n'a aucun acces direct aux tables ; fonctions d'administration non exposees", () => {
  it.each(["teachers", "teacher_assignments", "user_roles", "role_audit_log", "assignment_import_log", "import_closed_values"])(
    "SELECT direct sur %s refuse",
    async (t) => {
      await expect(call(admin, ADMIN_SCOPE(), `SELECT * FROM ${t}`)).rejects.toMatchObject({ code: "42501" });
    }
  );

  it("INSERT direct d'une affectation refuse", async () => {
    await expect(
      call(admin, ADMIN_SCOPE(), `INSERT INTO teacher_assignments (unit_id, teacher_id, class_id, discipline, school_year, date_debut) SELECT $1, id, id, 'x', 'y', now() FROM teachers LIMIT 1`, [uA])
    ).rejects.toMatchObject({ code: "42501" });
  });

  it.each([
    "grant_user_role(uuid,text,uuid)",
    "revoke_user_role(uuid,text,uuid)",
    "analyze_assignment_import(jsonb)",
    "app_is_central_admin()",
    "import_is_blank(text)",
    "import_safe_date(text)",
  ])("EXECUTE sur %s non accorde a app_role", async (f) => {
    const { rows } = await su.query("SELECT has_function_privilege('app_role', $1::regprocedure, 'EXECUTE') AS ok", [f]);
    expect(rows[0].ok).toBe(false);
  });
});

describe("administration des roles et journaux append-only", () => {
  it("grant puis revoke : la ligne disparait et les deux actions sont journalisees", async () => {
    await su.query("SELECT grant_user_role($1, 'admin_fonctionnel_central', $2)", [nobody, admin]);
    expect((await su.query("SELECT count(*)::int n FROM user_roles WHERE user_id = $1", [nobody])).rows[0].n).toBe(1);
    await su.query("SELECT revoke_user_role($1, 'admin_fonctionnel_central', $2)", [nobody, admin]);
    expect((await su.query("SELECT count(*)::int n FROM user_roles WHERE user_id = $1", [nobody])).rows[0].n).toBe(0);
    const { rows } = await su.query("SELECT action FROM role_audit_log WHERE user_id = $1", [nobody]);
    expect(rows.map((r) => r.action).sort()).toEqual(["grant", "revoke"]);
  });

  it("un role inconnu est refuse par CHECK", async () => {
    await expect(su.query("SELECT grant_user_role($1, 'super_dieu', $2)", [nobody, admin])).rejects.toMatchObject({ code: "23514" });
  });

  it("le proprietaire du schema ne peut ni modifier ni supprimer les journaux de roles et d'imports", async () => {
    await su.query("SELECT grant_user_role($1, 'admin_fonctionnel_central', $2)", [nobody, admin]);
    await apply(admin, ADMIN_SCOPE(), [ligne(8)]);
    const owner = new Client({ connectionString: process.env.SCHEMA_OWNER_DATABASE_URL });
    await owner.connect();
    try {
      for (const t of ["role_audit_log", "assignment_import_log"]) {
        const u = await owner.query(`UPDATE ${t} SET performed_at = now()`).catch((e) => e);
        const d = await owner.query(`DELETE FROM ${t}`).catch((e) => e);
        for (const r of [u, d]) expect(r.code === "42501" || r.rowCount === 0).toBe(true);
      }
    } finally {
      await owner.end();
      await su.query("SELECT revoke_user_role($1, 'admin_fonctionnel_central', $2)", [nobody, admin]);
    }
    expect((await su.query("SELECT count(*)::int n FROM role_audit_log WHERE user_id = $1", [nobody])).rows[0].n).toBeGreaterThanOrEqual(2);
    expect((await su.query("SELECT count(*)::int n FROM assignment_import_log")).rows[0].n).toBe(1);
  });
});

describe("referentiel des enseignants", () => {
  it("compteurs crees / mis a jour / inchanges, sans doublon", async () => {
    expect(await loadRef(admin, ADMIN_SCOPE(), REF)).toEqual({ crees: 0, mis_a_jour: 0, inchanges: 3 });
    const modif = REF.map((t, i) => (i === 0 ? { ...t, site: "AUTRE" } : t));
    expect(await loadRef(admin, ADMIN_SCOPE(), modif)).toEqual({ crees: 0, mis_a_jour: 1, inchanges: 2 });
    expect(await loadRef(admin, ADMIN_SCOPE(), [...modif, { ...REF[0], matricule: "FICT-T-009", nom: "Fictif 009" }])).toEqual({ crees: 1, mis_a_jour: 0, inchanges: 3 });
    expect((await su.query("SELECT count(*)::int n FROM teachers WHERE matricule LIKE 'FICT-%'")).rows[0].n).toBe(4);
  });

  it("un lot invalide est rejete en entier (matricule vide, matricule en double, nom vide)", async () => {
    await expect(loadRef(admin, ADMIN_SCOPE(), [{ ...REF[0], matricule: "  " }])).rejects.toMatchObject({ code: "22023" });
    await expect(loadRef(admin, ADMIN_SCOPE(), [REF[0], { ...REF[0], matricule: " fict-t-001 " }])).rejects.toMatchObject({ code: "22023" });
    await expect(loadRef(admin, ADMIN_SCOPE(), [{ ...REF[0], matricule: "FICT-T-777", nom: "" }])).rejects.toMatchObject({ code: "22023" });
    expect((await su.query("SELECT count(*)::int n FROM teachers WHERE matricule = 'FICT-T-777'")).rows[0].n).toBe(0);
  });

  it("un enseignant absent du lot n'est jamais supprime", async () => {
    await loadRef(admin, ADMIN_SCOPE(), [REF[0]]);
    expect((await su.query("SELECT count(*)::int n FROM teachers WHERE matricule LIKE 'FICT-T-%'")).rows[0].n).toBe(3);
  });

  it("v_teachers : l'administrateur voit tout le referentiel, le directeur seulement les enseignants affectes dans son perimetre", async () => {
    expect((await call(admin, ADMIN_SCOPE(), "SELECT matricule FROM v_teachers WHERE matricule LIKE 'FICT-T-%' ORDER BY 1")).map((r) => r.matricule)).toEqual([
      "FICT-T-001", "FICT-T-002", "FICT-T-003",
    ]);
    expect(await call(directeur, [uA], "SELECT matricule FROM v_teachers")).toEqual([]);
    await apply(admin, ADMIN_SCOPE(), [ligne(8), ligne(9, { unite: LIB.B, matricule: "FICT-T-002", niveau: "1AC", classe: "1AC-A", discipline: "Mathematiques" })]);
    expect((await call(directeur, [uA], "SELECT matricule FROM v_teachers")).map((r) => r.matricule)).toEqual(["FICT-T-001"]);
  });
});

describe("import des affectations : application, cle naturelle, tout ou rien", () => {
  it("fichier valide : cree les lignes, journalise, rapport sans donnee nominative", async () => {
    const rows = [ligne(8), ligne(9, { classe: "6AP-B" }), ligne(10, { matricule: "FICT-T-003", discipline: "Arabe", date_fin: "2027-01-30" })];
    const r = await apply(admin, ADMIN_SCOPE(), rows, "sha-1");
    expect(r).toMatchObject({ statut: "applique", lignes: 3, a_creer: 3, a_mettre_a_jour: 0, inchangees: 0 });
    expect(r.quarantaine).toEqual([]);
    expect(JSON.stringify(r)).not.toMatch(/Fictif|Enseignant/);
    expect(await nbAffectations()).toBe(3);
    const log = (await su.query("SELECT statut, file_sha256, creees, performed_by FROM assignment_import_log")).rows;
    expect(log).toEqual([{ statut: "applique", file_sha256: "sha-1", creees: 3, performed_by: admin }]);
  });

  it("fichier renvoye corrige : met a jour, ne duplique pas ; renvoi a l'identique : inchange", async () => {
    await apply(admin, ADMIN_SCOPE(), [ligne(8), ligne(9, { classe: "6AP-B" })]);
    const rejeu = await apply(admin, ADMIN_SCOPE(), [ligne(8), ligne(9, { classe: "6AP-B" })]);
    expect(rejeu).toMatchObject({ a_creer: 0, a_mettre_a_jour: 0, inchangees: 2 });
    const corrige = await apply(admin, ADMIN_SCOPE(), [
      ligne(8, { date_fin: "2027-01-30" }),
      ligne(9, { classe: "6AP-B" }),
      ligne(10, { matricule: "FICT-T-003", discipline: "Arabe" }),
    ]);
    expect(corrige).toMatchObject({ a_creer: 1, a_mettre_a_jour: 1, inchangees: 1 });
    expect(await nbAffectations()).toBe(3);
    const { rows } = await su.query(
      "SELECT to_char(a.date_fin,'YYYY-MM-DD') f FROM teacher_assignments a JOIN teachers t ON t.id=a.teacher_id JOIN classes c ON c.id=a.class_id WHERE t.matricule='FICT-T-001' AND c.name='6AP-A' AND c.unit_id=$1",
      [uA]
    );
    expect(rows[0].f).toBe("2027-01-30");
  });

  it("TOUT OU RIEN : une seule ligne en quarantaine et rien n'est applique ; le refus est journalise", async () => {
    const r = await apply(admin, ADMIN_SCOPE(), [ligne(8), ligne(9, { classe: "6AP-B" }), ligne(10, { matricule: "FICT-ABSENT" })]);
    expect(r.statut).toBe("refuse");
    expect(motifs(r)).toEqual(["10:matricule_inconnu"]);
    expect(await nbAffectations()).toBe(0);
    const log = (await su.query("SELECT statut, creees, en_quarantaine FROM assignment_import_log")).rows;
    expect(log).toEqual([{ statut: "refuse", creees: 0, en_quarantaine: 1 }]);
  });

  it("TOUT OU RIEN aussi sur un fichier deja applique : un envoi corrige mais encore fautif ne modifie rien", async () => {
    await apply(admin, ADMIN_SCOPE(), [ligne(8)]);
    const r = await apply(admin, ADMIN_SCOPE(), [ligne(8, { date_fin: "2027-01-30" }), ligne(9, { discipline: "Physique" })]);
    expect(r.statut).toBe("refuse");
    expect((await su.query("SELECT date_fin FROM teacher_assignments")).rows[0].date_fin).toBeNull();
  });

  it("fichier sans aucune ligne de donnees : refuse, trace", async () => {
    const r = await apply(admin, ADMIN_SCOPE(), []);
    expect(r).toMatchObject({ statut: "refuse", raison: "aucune ligne de donnees" });
  });

  it("l'apercu n'ecrit RIEN (ni affectation, ni journal)", async () => {
    const r = await preview(admin, ADMIN_SCOPE(), [ligne(8), ligne(9, { classe: "6AP-B" })]);
    expect(r).toMatchObject({ a_creer: 2 });
    expect(r).not.toHaveProperty("lignes_resolues");
    expect(await nbAffectations()).toBe(0);
    expect((await su.query("SELECT count(*)::int n FROM assignment_import_log")).rows[0].n).toBe(0);
  });

  it("fichier multi-unites dans le perimetre : accepte, sans regle speciale", async () => {
    const r = await apply(admin, ADMIN_SCOPE(), [
      ligne(8),
      ligne(9, { unite: LIB.B, matricule: "FICT-T-002", niveau: "1AC", classe: "1AC-A", discipline: "Mathematiques" }),
    ]);
    expect(r.statut).toBe("applique");
    expect((await su.query("SELECT DISTINCT unit_id FROM teacher_assignments")).rows.length).toBe(2);
  });

  it("les affectations ecrites ne sont visibles du directeur de A que pour A (RLS par unite)", async () => {
    await apply(admin, ADMIN_SCOPE(), [
      ligne(8),
      ligne(9, { unite: LIB.B, matricule: "FICT-T-002", niveau: "1AC", classe: "1AC-A", discipline: "Mathematiques" }),
    ]);
    const rows = await call(directeur, [uA], "SELECT unit_id FROM v_teacher_assignments");
    expect(rows.map((r) => r.unit_id)).toEqual([uA]);
  });
});

describe("motifs de quarantaine : numero de ligne + motif, un par anomalie", () => {
  const cas = [
    ["unite_inconnue", { unite: "ECOLE INCONNUE_PRIMAIRE" }],
    ["matricule_vide", { matricule: "   " }],
    ["matricule_inconnu", { matricule: "FICT-99-999" }],
    ["discipline_non_reconnue", { discipline: "Physique" }],
    ["annee_scolaire_inconnue", { annee: "2025-2026" }],
    ["niveau_non_reconnu", { niveau: "7AP" }],
    ["niveau_incoherent_avec_le_cycle", { niveau: "2BAC" }],
    ["classe_inexistante", { classe: "4AP-Q" }],
    ["dates_incoherentes", { date_debut: "2027-02-01", date_fin: "2027-01-30" }],
    ["dates_incoherentes", { date_debut: "07/09/2026" }],
    ["ligne_incomplete", { classe: "" }],
    ["ligne_incomplete", { date_debut: "" }],
  ];
  it.each(cas)("%s", async (motif, surcharge) => {
    const r = await preview(admin, ADMIN_SCOPE(), [ligne(8), ligne(12, { classe: "6AP-B", ...surcharge })]);
    expect(motifs(r)).toContain(`12:${motif}`);
    expect(r.quarantaine.every((q) => q.ligne === 12)).toBe(true);
    expect(r.quarantaine.every((q) => q.detail.length > 10)).toBe(true);
  });

  it("matricule_inconnu : message EXACT demande par le directeur de projet", async () => {
    const r = await preview(admin, ADMIN_SCOPE(), [ligne(8, { matricule: "FICT-99-999" })]);
    expect(r.quarantaine[0]).toMatchObject({ ligne: 8, motif: "matricule_inconnu", detail: MSG_MATRICULE_INCONNU });
  });

  it("doublon_dans_le_fichier : la 2e occurrence est signalee et renvoie a la premiere ligne", async () => {
    const r = await preview(admin, ADMIN_SCOPE(), [ligne(8), ligne(9), ligne(10, { classe: "6AP-B" })]);
    expect(motifs(r)).toEqual(["9:doublon_dans_le_fichier"]);
    expect(r.quarantaine[0].detail).toContain("ligne 8");
  });

  it("l'import ne cree JAMAIS d'enseignant", async () => {
    const avant = (await su.query("SELECT count(*)::int n FROM teachers")).rows[0].n;
    await apply(admin, ADMIN_SCOPE(), [ligne(8, { matricule: "FICT-NOUVEAU" })]);
    expect((await su.query("SELECT count(*)::int n FROM teachers")).rows[0].n).toBe(avant);
  });

  it("niveaux coherents acceptes (primaire/6AP, college/1AC) ; une classe n'existe que dans SON unite", async () => {
    const ok = await preview(admin, ADMIN_SCOPE(), [
      ligne(8),
      ligne(9, { unite: LIB.B, matricule: "FICT-T-002", niveau: "1AC", classe: "1AC-A", discipline: "Mathematiques" }),
    ]);
    expect(ok.quarantaine).toEqual([]);
    const ko = await preview(admin, ADMIN_SCOPE(), [ligne(8, { unite: LIB.B, niveau: "1AC" })]);
    expect(motifs(ko)).toEqual(["8:classe_inexistante"]);
  });
});

describe("regle 4 : hors perimetre == inconnu, sans cas particulier", () => {
  it("une unite connue mais hors du perimetre de l'administrateur donne EXACTEMENT le meme rapport qu'une unite inconnue", async () => {
    const horsPerimetre = await preview(admin, ADMIN_SCOPE(), [ligne(8, { unite: LIB.C })]);
    const inconnue = await preview(admin, ADMIN_SCOPE(), [ligne(8, { unite: "ECOLE INEXISTANTE_PRIMAIRE" })]);
    expect(horsPerimetre).toEqual(inconnue);
    expect(motifs(horsPerimetre)).toEqual(["8:unite_inconnue"]);
  });

  it("le meme libelle devient valide quand le perimetre l'inclut (la regle suit le perimetre, pas une liste figee)", async () => {
    const r = await preview(admin, [uA, uB, uC], [ligne(8, { unite: LIB.C, classe: "6AP-A" })]);
    expect(r.quarantaine).toEqual([]);
  });

  it("un fichier contenant une ligne hors perimetre est refuse en entier (tout ou rien)", async () => {
    const r = await apply(admin, ADMIN_SCOPE(), [ligne(8), ligne(9, { unite: LIB.C })]);
    expect(r.statut).toBe("refuse");
    expect(await nbAffectations()).toBe(0);
  });

  it("perimetre vide : toute ligne est unite_inconnue", async () => {
    const r = await preview(admin, [], [ligne(8)]);
    expect(motifs(r)).toEqual(["8:unite_inconnue"]);
  });
});

describe("entrees invalides rejetees avant toute analyse", () => {
  it("ni tableau, ni numero de ligne : erreur ; trop de lignes : erreur", async () => {
    await expect(call(admin, ADMIN_SCOPE(), "SELECT preview_assignment_import('{}'::jsonb)")).rejects.toMatchObject({ code: "22023" });
    await expect(preview(admin, ADMIN_SCOPE(), [{ matricule: "x" }])).rejects.toMatchObject({ code: "22023" });
    await expect(
      call(admin, ADMIN_SCOPE(), "SELECT preview_assignment_import((SELECT jsonb_agg(jsonb_build_object('ligne', g)) FROM generate_series(1, 20001) g))")
    ).rejects.toMatchObject({ code: "54000" });
  });
});
