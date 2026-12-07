/*
 * Service de l'ecran /admin/import, contre la base de test (app_role, RLS) : classeurs .xlsx REELS produits par le
 * generateur de dev, donnees FICTIVES (matricules FICT-S-*). Verifie : reserve a l'administrateur ; l'apercu n'ecrit RIEN ;
 * aucun nom dans le rapport ; REFUS DE FICHIER distinct de QUARANTAINE DE LIGNE ; jeton a usage unique, lie a l'utilisateur,
 * expirant ; avertissements rendus avant l'application et non bloquants.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });
import { previsualiser, appliquer, _viderAttentes, CODE_REFUS_VERS_CONSIGNE, LIBELLE_MOTIF } from "../../src/import-affectations/service.ts";
import { estAdministrateurCentral } from "../../src/data-access/imports.ts";
import { classeur, jour } from "../../src/dev/affectations.ts";

const LIB = "ECOLE BENGUERIR_PRIMAIRE";
let su, admin, directeur, autre, uA, lv6AP;
const createdUnits = [];
const createdLevels = [];
let cycleAvant;

const cellules = (n, o = {}) => {
  const m = o.matricule ?? "FICT-S-001";
  return [
    "2026-2027", LIB, m, o.nom ?? `Fictif ${m.slice(-3)}`, "Enseignant", "Francais", "6AP", o.classe ?? "6AP-A",
    o.debut ?? jour("2026-09-07"), null,
  ];
};
const REF = ["001", "002"].map((n) => ({
  matricule: `FICT-S-${n}`, nom: `Fictif ${n}`, prenom: "Enseignant", emploi: "Enseignant", discipline: "Francais",
  code_discipline: "FR", site: "BENGUERIR", cycle: "PRIMAIRE",
}));

async function asApp(userId, fn) {
  const c = new Client({ connectionString: process.env.APP_ROLE_DATABASE_URL });
  await c.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await c.query("SELECT set_config('app.current_unit_ids', $1, true)", [uA]);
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
const nbAffectations = async () => (await su.query("SELECT count(*)::int n FROM teacher_assignments")).rows[0].n;
const purger = async () => {
  await su.query("DELETE FROM teacher_assignments");
  await su.query("DELETE FROM assignment_import_log");
  await su.query("BEGIN");
  await su.query("SET LOCAL session_replication_role = replica");
  await su.query("DELETE FROM teacher_status_log");
  await su.query("DELETE FROM teachers WHERE matricule LIKE 'FICT-S-%'");
  await su.query("COMMIT");
};

beforeAll(async () => {
  su = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await su.connect();
  const ins = await su.query("INSERT INTO units (code, name) VALUES ('BENGUERIR-PRIMAIRE', 'x (test service)') ON CONFLICT (code) DO NOTHING RETURNING id");
  if (ins.rowCount) createdUnits.push(ins.rows[0].id);
  uA = (await su.query("SELECT id FROM units WHERE code = 'BENGUERIR-PRIMAIRE'")).rows[0].id;
  cycleAvant = (await su.query("SELECT cycle FROM units WHERE id = $1", [uA])).rows[0].cycle;
  await su.query("UPDATE units SET cycle = 'PRIMAIRE' WHERE id = $1", [uA]);
  const lv = await su.query("INSERT INTO levels (code, name) VALUES ('6AP', '6AP (test service)') ON CONFLICT (code) DO NOTHING RETURNING id");
  if (lv.rowCount) createdLevels.push(lv.rows[0].id);
  lv6AP = (await su.query("SELECT id FROM levels WHERE code = '6AP'")).rows[0].id;
  await su.query("DELETE FROM import_unit_aliases WHERE unit_id = $1", [uA]);
  await su.query("INSERT INTO import_unit_aliases (alias_raw, unit_id, source) VALUES ($1, $2, 'canevas')", [LIB, uA]);
  await su.query("INSERT INTO classes (unit_id, level_id, name) VALUES ($1, $2, '6AP-A'), ($1, $2, '6AP-B')", [uA, lv6AP]);
  const us = await su.query(
    "INSERT INTO users (google_subject, email) VALUES ('ts-admin','admin@ts.test'), ('ts-dir','dir@ts.test'), ('ts-autre','autre@ts.test') RETURNING id, google_subject");
  const id = (s) => us.rows.find((r) => r.google_subject === s).id;
  admin = id("ts-admin"); directeur = id("ts-dir"); autre = id("ts-autre");
  await su.query("INSERT INTO user_unit_grants (user_id, unit_id) VALUES ($1,$4), ($2,$4), ($3,$4)", [admin, directeur, autre, uA]);
  await su.query("SELECT grant_user_role($1, 'admin_fonctionnel_central', $1)", [admin]);
  await su.query("SELECT grant_user_role($1, 'admin_fonctionnel_central', $1)", [autre]); // 2e administrateur : pour tester le jeton lie a l'utilisateur
});

beforeEach(async () => {
  _viderAttentes();
  await purger();
  await asApp(admin, (c) => c.query("SELECT load_teacher_referentiel($1::jsonb)", [JSON.stringify(REF)]));
});

afterAll(async () => {
  await purger();
  const mine = [admin, directeur, autre];
  await su.query("DELETE FROM role_audit_log WHERE user_id = ANY($1)", [mine]);
  await su.query("DELETE FROM user_roles WHERE user_id = ANY($1)", [mine]);
  await su.query("DELETE FROM user_unit_grants WHERE user_id = ANY($1)", [mine]);
  await su.query("DELETE FROM users WHERE id = ANY($1)", [mine]);
  await su.query("DELETE FROM classes WHERE unit_id = $1 AND level_id = $2", [uA, lv6AP]);
  if (createdLevels.length) await su.query("DELETE FROM levels WHERE id = ANY($1)", [createdLevels]);
  await su.query("UPDATE units SET cycle = $2 WHERE id = $1", [uA, cycleAvant]);
  await su.query("DELETE FROM import_unit_aliases WHERE unit_id = $1", [uA]);
  if (createdUnits.length) await su.query("DELETE FROM units WHERE id = ANY($1)", [createdUnits]);
  await su.end();
});

describe("reserve a l'administrateur fonctionnel central", () => {
  it("le role se lit par v_my_roles ; le directeur de meme perimetre n'a pas le role et la base refuse (42501)", async () => {
    expect(await estAdministrateurCentral(admin)).toBe(true);
    expect(await estAdministrateurCentral(directeur)).toBe(false);
    const f = await classeur([cellules(8)]);
    await expect(previsualiser(directeur, f)).rejects.toMatchObject({ code: "42501" });
    expect(await nbAffectations()).toBe(0);
  });
});

describe("apercu puis application", () => {
  it("l'apercu n'ecrit RIEN ; le rapport ne contient AUCUN nom ; l'application est tout ou rien et le jeton est a usage unique", async () => {
    const f = await classeur([cellules(8), cellules(9, { matricule: "FICT-S-002", classe: "6AP-B" })], { exemples: "intacts" });
    const r = await previsualiser(admin, f);
    expect(r.type).toBe("rapport");
    expect(r.jeton).toEqual(expect.any(String));
    expect(r.base).toMatchObject({ lignes: 2, aCreer: 2, aMettreAJour: 0, inchangees: 0 });
    expect(r.fichier.exemplesIgnores).toBe(3);
    expect(await nbAffectations()).toBe(0);
    expect(JSON.stringify(r)).not.toMatch(/Fictif|Enseignant/);

    const a = await appliquer(admin, r.jeton);
    expect(a).toMatchObject({ type: "resultat", statut: "applique", base: { aCreer: 2 } });
    expect(await nbAffectations()).toBe(2);
    expect(await appliquer(admin, r.jeton)).toEqual({ type: "jeton_expire" });
    expect(await nbAffectations()).toBe(2);

    const r2 = await previsualiser(admin, f);
    expect(r2.base).toMatchObject({ aCreer: 0, inchangees: 2 });
  });

  it("dates en texte : comptees dans le rapport", async () => {
    const f = await classeur([cellules(8, { debut: "07/09/2026" })]);
    const r = await previsualiser(admin, f);
    expect(r.fichier.datesLuesCommeTexte).toBe(1);
    expect(r.jeton).not.toBeNull();
  });

  it("avertissement (nom different) : rendu, NON bloquant, jeton delivre ; le message ne reproduit aucun nom", async () => {
    const f = await classeur([cellules(8, { nom: "Autre Nom Fictif" })]);
    const r = await previsualiser(admin, f);
    expect(r.avertissements.map((x) => x.motif)).toEqual(["nom_different_du_referentiel"]);
    expect(r.avertissements[0].libelle).toBe(LIBELLE_MOTIF.nom_different_du_referentiel);
    expect(r.jeton).not.toBeNull();
    expect(JSON.stringify(r)).not.toMatch(/Autre Nom/);
  });
});

describe("QUARANTAINE DE LIGNE != REFUS DE FICHIER", () => {
  it("ligne en quarantaine : type rapport, numero de ligne Excel + motif, AUCUN jeton, rien d'ecrit", async () => {
    const f = await classeur([cellules(8), cellules(9, { matricule: "FICT-S-999" })]);
    const r = await previsualiser(admin, f);
    expect(r.type).toBe("rapport");
    expect(r.jeton).toBeNull();
    expect(r.quarantaine).toMatchObject([{ ligne: 9, motif: "matricule_inconnu", libelle: LIBELLE_MOTIF.matricule_inconnu }]);
    expect(r.quarantaine[0].detail).toBe("matricule absent du référentiel enseignants, faire mettre à jour le référentiel avant de relancer");
    expect(await nbAffectations()).toBe(0);
  });

  it("SIGNAL DE CONFIGURATION : 100 % des lignes en echec sur la resolution d'unite => l'administrateur est prevenu, sans rien reveler du reseau", async () => {
    const inconnue = (n) => { const c = cellules(n); c[1] = "ECOLE INEXISTANTE_PRIMAIRE"; return c; };
    const r = await previsualiser(admin, await classeur([inconnue(8), inconnue(9, { matricule: "FICT-S-002" })]));
    expect(r.quarantaine.map((q) => q.motif)).toEqual(["unite_inconnue", "unite_inconnue"]);
    expect(r.quarantaine[0].libelle).toBe("Établissement inconnu ou hors périmètre"); // le message du directeur est inchange
    expect(r.signalConfiguration).toMatch(/probablement un défaut de configuration/);
    expect(r.signalConfiguration).not.toMatch(/BENGUERIR|INEXISTANTE|alias|13/i); // rien du reseau
    // table d'alias reellement vide : meme signal
    await su.query("DELETE FROM import_unit_aliases WHERE unit_id = $1", [uA]);
    const vide = await previsualiser(admin, await classeur([cellules(8), cellules(9, { matricule: "FICT-S-002" })]));
    expect(vide.signalConfiguration).not.toBeNull();
    await su.query("INSERT INTO import_unit_aliases (alias_raw, unit_id, source) VALUES ($1, $2, 'canevas')", [LIB, uA]);
  });
  it("pas de signal quand UNE SEULE ligne echoue sur l'unite, ou quand l'echec a un autre motif", async () => {
    const inconnue = cellules(9, { matricule: "FICT-S-002" }); inconnue[1] = "ECOLE INEXISTANTE_PRIMAIRE";
    expect((await previsualiser(admin, await classeur([cellules(8), inconnue]))).signalConfiguration).toBeNull();
    const autre = await previsualiser(admin, await classeur([cellules(8, { matricule: "FICT-S-999" })]));
    expect(autre.quarantaine[0].motif).toBe("matricule_inconnu");
    expect(autre.signalConfiguration).toBeNull();
    expect((await previsualiser(admin, await classeur([cellules(8)]))).signalConfiguration).toBeNull(); // fichier sain
  });

  it("refus de fichier : type refus_fichier (jamais rapport), code, consigne, aucune ligne examinee", async () => {
    const poubelle = Buffer.from("ceci n'est pas un classeur Excel, mais du texte quelconque assez long");
    const r = await previsualiser(admin, poubelle);
    expect(r).toMatchObject({ type: "refus_fichier", code: "archive_refusee" });
    expect(r.consigne).toBe(CODE_REFUS_VERS_CONSIGNE.archive_refusee.consigne);
    expect(r).not.toHaveProperty("quarantaine");

    const renomme = await previsualiser(admin, await classeur([cellules(8)], { nomOngletAffectations: "Affectation" }));
    expect(renomme).toMatchObject({ type: "refus_fichier", code: "onglet_absent" });
    const entete = await previsualiser(admin, await classeur([cellules(8)], { entete: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"] }));
    expect(entete).toMatchObject({ type: "refus_fichier", code: "entete_introuvable" });
    expect(await previsualiser(admin, null)).toMatchObject({ type: "refus_fichier", code: "aucun_fichier" });
  });

  it("chaque code de refus que la garde et le lecteur peuvent produire a un titre et une consigne propres", () => {
    for (const code of [
      "archive_refusee", "xlsx_invalide", "onglet_absent", "entete_introuvable", "numerotation_lignes_absente",
      "numerotation_cellules_absente", "trop_de_lignes", "delai_depasse", "memoire_depassee", "lecture",
    ]) {
      expect(CODE_REFUS_VERS_CONSIGNE[code], code).toBeDefined();
      expect(CODE_REFUS_VERS_CONSIGNE[code].consigne.length).toBeGreaterThan(20);
    }
  });
});

describe("jeton d'application : lie a l'utilisateur, a duree limitee", () => {
  it("un autre administrateur ne peut pas utiliser le jeton ; le titulaire le peut encore ensuite", async () => {
    const r = await previsualiser(admin, await classeur([cellules(8)]));
    expect(await appliquer(autre, r.jeton)).toEqual({ type: "jeton_expire" });
    expect(await nbAffectations()).toBe(0);
    expect((await appliquer(admin, r.jeton)).statut).toBe("applique");
  });

  it("jeton inconnu ou expire : rien n'est applique", async () => {
    expect(await appliquer(admin, "inconnu")).toEqual({ type: "jeton_expire" });
    const vieux = await previsualiser(admin, await classeur([cellules(8)]), { maintenant: Date.now() - 16 * 60_000 });
    expect(await appliquer(admin, vieux.jeton)).toEqual({ type: "jeton_expire" });
    expect(await nbAffectations()).toBe(0);
  });

  it("si la situation change entre l'apercu et l'application, la base re-controle : refus journalise, rien d'ecrit", async () => {
    const r = await previsualiser(admin, await classeur([cellules(8)]));
    await su.query("DELETE FROM classes WHERE unit_id = $1 AND name = '6AP-A'", [uA]);
    try {
      const a = await appliquer(admin, r.jeton);
      expect(a).toMatchObject({ type: "resultat", statut: "refuse" });
      expect(a.quarantaine.map((q) => q.motif)).toEqual(["classe_inexistante"]);
      expect(await nbAffectations()).toBe(0);
    } finally {
      await su.query("INSERT INTO classes (unit_id, level_id, name) VALUES ($1, $2, '6AP-A')", [uA, lv6AP]);
    }
  });
});
