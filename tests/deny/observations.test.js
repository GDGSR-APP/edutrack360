/*
 * Observations persistees (migration 21) : creation idempotente, enregistrement continu sans rejet du brouillon, concurrence
 * optimiste, coherences exigees a la VALIDATION, lecture seule apres validation, reouverture motivee et autorisee,
 * historique et audit en ajout seul, delai de 48 h, et surtout VISIBILITE (adversariale) : l'auteur, plus direction pedagogique /
 * cellule centrale dans leur perimetre ; jamais un autre evaluateur, meme dans la meme unite.
 * Aucun test existant pour ces objets. Donnees FICTIVES (matricule FICT-*, comptes t21-*).
 * Consigne du directeur de projet : « Qui la voit : l'evaluateur qui l'a faite, plus la direction pedagogique et la cellule
 * centrale selon leur habilitation. Pas les autres evaluateurs, meme dans la meme unite. Perimetre par unite ET rattachement
 * explicite. Une observation validee est en lecture seule. Sa reouverture exige un motif, une autorisation et un evenement d'audit. »
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import dotenv from "dotenv";
import { evaluerFiche } from "../../src/observation/calcul.ts";
dotenv.config({ path: ".env.test" });

const DOC = JSON.parse(readFileSync("docs/referentiel/referentiel-gdgsr-v1.json", "utf8"));
const VERSION = "TEST-OBS-21-" + Date.now();
let su;
let uA, uB, lvl, clsA, clsB, teacher;
let hier;
const U = {}; // utilisateurs
const crees = { units: [], levels: [] };
const nouvelId = () => crypto.randomUUID();

async function asApp(userId, unitIds, run) {
  const c = new Client({ connectionString: process.env.APP_ROLE_DATABASE_URL });
  await c.connect();
  try {
    await c.query("BEGIN");
    if (userId) await c.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    if (unitIds) await c.query("SELECT set_config('app.current_unit_ids', $1, true)", [unitIds.join(",")]);
    const out = await run(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}
const q = (user, units, sql, params) => asApp(user ? U[user] : null, units, async (c) => (await c.query(sql, params)).rows);
const fn = async (user, units, sql, params) => (await q(user, units, sql, params))[0].r;
const code = async (p) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return e.code ?? e.message;
  }
};

const creer = (user, units, id, o = {}) =>
  fn(user, units, "SELECT create_observation($1, $2, $3, $4, $5, $6) AS r", [id, o.classe ?? clsA, o.enseignant ?? teacher, o.discipline ?? "Francais", o.mode ?? "direct", o.date ?? hier]);
const sauver = (user, units, id, rev, patch) => fn(user, units, "SELECT save_observation($1, $2, $3::jsonb) AS r", [id, rev, JSON.stringify(patch)]);
const soumettre = (user, units, id, rev, resultat) => fn(user, units, "SELECT submit_observation($1, $2, $3::jsonb) AS r", [id, rev, JSON.stringify(resultat)]);
const vues = async (user, units) => (await q(user, units, "SELECT id FROM v_observations")).map((r) => r.id);

const POS = Object.fromEntries(DOC.indicateurs.map((i) => [i.code, 3]));
const MESURES_JSON = {
  etapes_cles: ["E1", "E2", "E3"], reformulation: { interroges: 4, capables: 3 }, erreurs_contenu: 0, modalites_travail: ["groupe", "collectif"],
  differenciation: 1, verifications: 3, retroactions: 6, ajustements: 2, questions_haut_niveau: 4, questions_total: 12, participation: 18, interruptions_discipline: 1,
  objectif_annonce: true, autoevaluation_pairs: false, seance_terminee: true, reprises_consigne: 1, supports_differents: 2, reponses_recueillies: 20, initiatives_spontanees: false,
};
const COHERENT = {
  effectif_present: 30, duree_prevue_s: 3000, duree_seance_s: 3000, temps_actif_s: 2000, temps_mort_s: 600,
  engages_1: 20, engages_2: 25, engages_3: 27, reussites_sortie: 22, mesures: MESURES_JSON, positionnement: POS, faits: {},
};
// le serveur calcule avec le referentiel lu en base, donc avec la version de l'observation
const REF_TEST = { ...DOC, version: { ...DOC.version, code: VERSION } };
const resultatDe = (pos = POS, faits = {}) => evaluerFiche(REF_TEST, pos, faits);

/** observation brouillon complete et coherente, prete a etre soumise */
async function brouillonPret(user = "evalA", o = {}) {
  const id = nouvelId();
  const c = await creer(user, [uA], id, o);
  const s = await sauver(user, [uA], id, c.revision, { ...COHERENT, ...(o.patch ?? {}) });
  return { id, revision: s.revision };
}

/** brouillon dont deux indicateurs non critiques sont NO et un autre a 4 : le score doit etre renormalise */
async function brouillonAvecNo() {
  const nonCritiques = DOC.indicateurs.filter((i) => !i.critique).slice(0, 2).map((i) => i.code);
  const pos = { ...POS, [nonCritiques[0]]: "NO", [nonCritiques[1]]: "NO", [DOC.indicateurs.find((i) => !i.critique && !nonCritiques.includes(i.code)).code]: 4 };
  return { ...(await brouillonPret("evalA", { patch: { positionnement: pos } })), pos };
}

beforeAll(async () => {
  su = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await su.connect();
  hier = (await su.query("SELECT ((now() AT TIME ZONE 'Africa/Casablanca')::date - 1)::text AS d")).rows[0].d; // jamais « dans le futur »
  const mk = async (c) => {
    const ins = await su.query("INSERT INTO units (code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING RETURNING id", [c, c + " (test 21)"]);
    if (ins.rowCount) crees.units.push(ins.rows[0].id);
    return (await su.query("SELECT id FROM units WHERE code = $1", [c])).rows[0].id;
  };
  uA = await mk("BENGUERIR-PRIMAIRE");
  uB = await mk("SAFI-PRIMAIRE");
  const li = await su.query("INSERT INTO levels (code, name) VALUES ('6AP', '6AP (test 21)') ON CONFLICT (code) DO NOTHING RETURNING id");
  if (li.rowCount) crees.levels.push(li.rows[0].id);
  lvl = (await su.query("SELECT id FROM levels WHERE code = '6AP'")).rows[0].id;
  clsA = (await su.query("INSERT INTO classes (unit_id, level_id, name) VALUES ($1, $2, 't21-A') RETURNING id", [uA, lvl])).rows[0].id;
  clsB = (await su.query("INSERT INTO classes (unit_id, level_id, name) VALUES ($1, $2, 't21-B') RETURNING id", [uB, lvl])).rows[0].id;
  teacher = (await su.query("INSERT INTO teachers (matricule, nom, prenom) VALUES ('FICT-T-210', 'Fictif 210', 'Enseignant') RETURNING id")).rows[0].id;
  await su.query("INSERT INTO teacher_assignments (unit_id, teacher_id, class_id, discipline, school_year, date_debut) VALUES ($1,$2,$3,'Francais','2026-2027','2026-09-07')", [uA, teacher, clsA]);
  await su.query("INSERT INTO teacher_assignments (unit_id, teacher_id, class_id, discipline, school_year, date_debut) VALUES ($1,$2,$3,'Francais','2026-2027','2026-09-07')", [uB, teacher, clsB]);
  const noms = ["evalA", "evalA2", "evalB", "dirA", "dirB", "ccAB", "adminA", "aucun", "auteurDir"];
  const us = await su.query("INSERT INTO users (google_subject, email) SELECT 't21-' || n, n || '@t21.test' FROM unnest($1::text[]) n RETURNING id, google_subject", [noms]);
  for (const n of noms) U[n] = us.rows.find((r) => r.google_subject === "t21-" + n).id;
  const g = (u, un) => su.query("INSERT INTO user_unit_grants (user_id, unit_id) VALUES ($1,$2)", [U[u], un]);
  await g("evalA", uA); await g("evalA2", uA); await g("evalB", uB); await g("dirA", uA); await g("dirB", uB);
  await g("ccAB", uA); await g("ccAB", uB); await g("adminA", uA); await g("auteurDir", uA); await g("aucun", uA);
  const role = (u, r) => su.query("INSERT INTO user_roles (user_id, role) VALUES ($1,$2)", [U[u], r]);
  await role("evalA", "evaluateur"); await role("evalA2", "evaluateur"); await role("evalB", "evaluateur");
  await role("dirA", "direction_pedagogique"); await role("dirB", "direction_pedagogique"); await role("ccAB", "cellule_centrale");
  await role("adminA", "admin_fonctionnel_central");
  await role("auteurDir", "evaluateur"); await role("auteurDir", "direction_pedagogique");
  const pub = JSON.parse(JSON.stringify(DOC));
  pub.version.code = VERSION;
  await su.query("SELECT publish_observation_referentiel($1::jsonb)", [JSON.stringify(pub)]);
  // la version la plus recente doit etre la notre (create_observation prend la plus recente)
  expect((await su.query("SELECT code FROM observation_referentiel_versions ORDER BY publie_le DESC, code DESC LIMIT 1")).rows[0].code).toBe(VERSION);
});

afterAll(async () => {
  await su.query("BEGIN");
  await su.query("SET LOCAL session_replication_role = replica"); // journaux et versions sont immuables : nettoyage de test uniquement
  const ids = Object.values(U);
  await su.query("DELETE FROM observation_evenements WHERE observation_id IN (SELECT id FROM observations WHERE evaluateur_id = ANY($1))", [ids]);
  await su.query("DELETE FROM observation_etats WHERE observation_id IN (SELECT id FROM observations WHERE evaluateur_id = ANY($1))", [ids]);
  await su.query("DELETE FROM observations WHERE evaluateur_id = ANY($1)", [ids]);
  const v = (await su.query("SELECT id FROM observation_referentiel_versions WHERE code = $1", [VERSION])).rows[0]?.id;
  if (v) {
    for (const t of ["observation_mesure_options", "observation_mesures", "observation_descripteurs", "observation_illustrations", "observation_indicateurs", "observation_domaines", "observation_classes", "observation_niveaux", "observation_parametres"]) {
      await su.query(`DELETE FROM ${t} WHERE version_id = $1`, [v]);
    }
    await su.query("DELETE FROM observation_referentiel_versions WHERE id = $1", [v]);
  }
  await su.query("DELETE FROM teacher_assignments WHERE teacher_id = $1", [teacher]);
  await su.query("DELETE FROM teacher_status_log WHERE teacher_id = $1", [teacher]);
  await su.query("DELETE FROM teachers WHERE id = $1", [teacher]);
  await su.query("DELETE FROM classes WHERE id = ANY($1)", [[clsA, clsB]]);
  await su.query("DELETE FROM user_roles WHERE user_id = ANY($1)", [ids]);
  await su.query("DELETE FROM role_audit_log WHERE user_id = ANY($1)", [ids]);
  await su.query("DELETE FROM user_unit_grants WHERE user_id = ANY($1)", [ids]);
  await su.query("DELETE FROM users WHERE id = ANY($1)", [ids]);
  if (crees.levels.length) await su.query("DELETE FROM levels WHERE id = ANY($1)", [crees.levels]);
  if (crees.units.length) await su.query("DELETE FROM units WHERE id = ANY($1)", [crees.units]);
  await su.query("COMMIT");
  await su.end();
});

describe("creation", () => {
  it("un evaluateur cree une observation ; le mode, l'unite (lue de la classe) et la version du referentiel sont enregistres", async () => {
    const id = nouvelId();
    const r = await creer("evalA", [uA], id, { mode: "differe" });
    expect(r).toMatchObject({ id, revision: 1, statut: "brouillon", mode: "differe" });
    const row = (await su.query("SELECT o.*, v.code AS version FROM observations o JOIN observation_referentiel_versions v ON v.id = o.referentiel_version_id WHERE o.id = $1", [id])).rows[0];
    expect(row).toMatchObject({ mode: "differe", unit_id: uA, evaluateur_id: U.evalA, version: VERSION, statut: "brouillon" });
    expect(row.saisie_le).toBeInstanceOf(Date); // horloge serveur
  });
  it("rejouer la creation avec le meme identifiant est idempotent ; un autre utilisateur sur cet identifiant est refuse", async () => {
    const id = nouvelId();
    const a = await creer("evalA", [uA], id);
    const b = await creer("evalA", [uA], id);
    expect(b).toMatchObject({ id, revision: a.revision });
    expect((await su.query("SELECT count(*)::int n FROM observation_evenements WHERE observation_id = $1 AND type = 'creation'", [id])).rows[0].n).toBe(1);
    expect(await code(creer("evalA2", [uA], id))).toBe("42501");
  });
  it("refus : sans role evaluateur, classe hors perimetre, affectation inconnue, mode inconnu, sans identite", async () => {
    expect(await code(creer("ccAB", [uA, uB], nouvelId()))).toBe("42501"); // la cellule centrale ne cree pas
    expect(await code(creer("adminA", [uA], nouvelId()))).toBe("42501");
    expect(await code(creer("aucun", [uA], nouvelId()))).toBe("42501");
    expect(await code(creer("evalB", [uB], nouvelId(), { classe: clsA }))).toBe("42501"); // classe de l'unite A, perimetre B
    expect(await code(creer("evalA", [uA], nouvelId(), { discipline: "Arabe" }))).toBe("22023");
    expect(await code(creer("evalA", [uA], nouvelId(), { mode: "papier" }))).toBe("22023");
    expect(await code(q(null, null, "SELECT create_observation($1,$2,$3,'Francais','direct',current_date)", [nouvelId(), clsA, teacher]))).toBe("42501");
  });
});

describe("creation par la direction pedagogique (referentiel : directeur pedagogique, coordinateur disciplinaire ou inspecteur interne)", () => {
  it("une direction pedagogique cree, enregistre et soumet SA propre observation ; une autre direction de l'unite la voit, pas en ecriture", async () => {
    const { id, revision } = await brouillonPret("dirA");
    expect((await soumettre("dirA", [uA], id, revision, resultatDe())).statut).toBe("valide");
    expect(await vues("dirA", [uA])).toContain(id);
    expect(await code(sauver("auteurDir", [uA], id, revision, { objet: "x" }))).toBe("42501"); // autre habilite, non auteur
    expect(await vues("evalA", [uA])).not.toContain(id); // un evaluateur de la meme unite ne la voit pas
  });
  it("la classe doit rester dans le perimetre de la direction", async () => {
    expect(await code(creer("dirB", [uB], nouvelId(), { classe: clsA }))).toBe("42501");
  });
});

describe("enregistrement continu : un brouillon n'est jamais rejete pour incoherence", () => {
  it("valeurs incoherentes entre elles acceptees en brouillon (actif+mort > duree, engages > effectif, reussites > effectif)", async () => {
    const id = nouvelId();
    const c = await creer("evalA", [uA], id);
    const s = await sauver("evalA", [uA], id, c.revision, { effectif_present: 10, duree_seance_s: 100, temps_actif_s: 90, temps_mort_s: 90, engages_1: 50, reussites_sortie: 99 });
    expect(s.revision).toBe(2);
    const [o] = await q("evalA", [uA], "SELECT effectif_present, engages_1, reussites_sortie FROM v_observations WHERE id = $1", [id]);
    expect(o).toEqual({ effectif_present: 10, engages_1: 50, reussites_sortie: 99 });
  });
  it("seuls les TYPES sont controles : negatif et texte non numerique refuses ; cle inconnue refusee (jamais ignoree)", async () => {
    const id = nouvelId();
    const c = await creer("evalA", [uA], id);
    expect(await code(sauver("evalA", [uA], id, c.revision, { temps_actif_s: -1 }))).toBe("23514");
    expect(await code(sauver("evalA", [uA], id, c.revision, { temps_actif_s: "douze" }))).toBe("22P02");
    expect(await code(sauver("evalA", [uA], id, c.revision, { temps_actiff_s: 12 }))).toBe("22023");
    expect(await code(sauver("evalA", [uA], id, c.revision, { mode: "direct" }))).toBe("22023"); // le mode ne se modifie pas
    expect(await code(sauver("evalA", [uA], id, c.revision, { statut: "valide" }))).toBe("22023");
  });
  it("concurrence optimiste : une ecriture fondee sur une revision perimee est refusee, pas ecrasee", async () => {
    const id = nouvelId();
    const c = await creer("evalA", [uA], id);
    const s1 = await sauver("evalA", [uA], id, c.revision, { objet: "tablette" });
    expect(await code(sauver("evalA", [uA], id, c.revision, { objet: "ordinateur" }))).toBe("EV001");
    expect((await q("evalA", [uA], "SELECT objet, revision FROM v_observations WHERE id = $1", [id]))[0]).toEqual({ objet: "tablette", revision: s1.revision });
  });
  it("seul l'auteur ecrit : direction, cellule, autre evaluateur de la meme unite, administrateur : refus", async () => {
    const id = nouvelId();
    const c = await creer("evalA", [uA], id);
    for (const u of ["dirA", "ccAB", "evalA2", "adminA"]) expect(await code(sauver(u, [uA, uB], id, c.revision, { objet: "x" })), u).toBe("42501");
  });
});

describe("soumission : les coherences sont exigees a la validation", () => {
  it("coherent : validee, instantane du resultat enregistre avec la version, etats avant/apres, audit", async () => {
    const { id, revision } = await brouillonPret();
    const r = await soumettre("evalA", [uA], id, revision, resultatDe());
    expect(r).toMatchObject({ statut: "valide", hors_delai: false });
    const o = (await su.query("SELECT statut, resultat, valide_par FROM observations WHERE id = $1", [id])).rows[0];
    expect(o.statut).toBe("valide");
    expect(o.resultat).toMatchObject({ score: 75, classe: "B", versionReferentiel: VERSION, provisoire: true });
    expect(o.valide_par).toBe(U.evalA);
    const etats = (await su.query("SELECT cause, instantane->>'statut' AS statut FROM observation_etats WHERE observation_id = $1 ORDER BY seq", [id])).rows;
    expect(etats).toEqual([{ cause: "avant_soumission", statut: "brouillon" }, { cause: "soumission", statut: "valide" }]); // le brouillon est CONSERVE
    expect((await su.query("SELECT type FROM observation_evenements WHERE observation_id = $1 ORDER BY seq", [id])).rows.map((x) => x.type)).toEqual(["creation", "soumission"]);
  });
  it.each([
    ["temps actif + temps mort > duree", { temps_actif_s: 2500, temps_mort_s: 600 }],
    ["un releve d'engagement > effectif", { engages_2: 31 }],
    ["reussites > effectif", { reussites_sortie: 31 }],
    ["mesure chronometree absente", { temps_mort_s: null }],
    ["effectif absent", { effectif_present: null }],
  ])("%s : refusee a la soumission (CHECK de la base), le brouillon reste intact", async (_n, patch) => {
    const { id, revision } = await brouillonPret("evalA", { patch });
    expect(await code(soumettre("evalA", [uA], id, revision, resultatDe()))).toBe("23514");
    expect((await su.query("SELECT statut FROM observations WHERE id = $1", [id])).rows[0].statut).toBe("brouillon");
  });
  it("positionnement : incomplet, trois NO, NO sur un critique, niveau 1 sans fait, niveau invalide : refuses par la base aussi", async () => {
    const sansI5 = { ...POS };
    delete sansI5.I5;
    const cas = [
      { positionnement: sansI5 },
      { positionnement: { ...POS, I1: "NO", I2: "NO", I3: "NO" } },
      { positionnement: { ...POS, I4: "NO" } },
      { positionnement: { ...POS, I6: 1 }, faits: {} },
      { positionnement: { ...POS, I6: 7 } },
    ];
    for (const p of cas) {
      const { id, revision } = await brouillonPret("evalA", { patch: p });
      expect(await code(soumettre("evalA", [uA], id, revision, resultatDe())), JSON.stringify(p).slice(0, 50)).toBe("23514");
    }
    const { id, revision } = await brouillonPret("evalA", { patch: { positionnement: { ...POS, I6: 1 }, faits: { I6: "fait" } } });
    expect((await soumettre("evalA", [uA], id, revision, resultatDe({ ...POS, I6: 1 }, { I6: "fait" }))).statut).toBe("valide");
  });
  it("mesure json absente a la soumission : refusee (rien n'est estime) ; 0 est une valeur", async () => {
    const sans = { ...MESURES_JSON };
    delete sans.verifications;
    const a = await brouillonPret("evalA", { patch: { mesures: sans } });
    expect(await code(soumettre("evalA", [uA], a.id, a.revision, resultatDe()))).toBe("23514");
    const b = await brouillonPret("evalA", { patch: { mesures: { ...MESURES_JSON, verifications: 0 } } });
    expect((await soumettre("evalA", [uA], b.id, b.revision, resultatDe())).statut).toBe("valide");
  });
  it("le serveur fournit l'instantane : absent ou calcule avec une AUTRE version : refuse ; revision perimee : refuse", async () => {
    const { id, revision } = await brouillonPret();
    expect(await code(soumettre("evalA", [uA], id, revision, { score: 99 }))).toBe("22023");
    expect(await code(soumettre("evalA", [uA], id, revision, { ...resultatDe(), versionReferentiel: "AUTRE" }))).toBe("22023");
    expect(await code(soumettre("evalA", [uA], id, revision - 1, resultatDe()))).toBe("EV001");
  });
  // un cas = un test : chacun doit echouer PAR LUI-MEME si le controle de score est retire (demonstration du 08/12/2026)
  describe("COHERENCE DU SCORE en base : un score qui ne correspond pas aux niveaux de la fiche est refuse (EV002), quelle qu'en soit la cause", () => {
    it("score force (100)", async () => {
      const { id, revision } = await brouillonPret();
      expect(await code(soumettre("evalA", [uA], id, revision, { ...resultatDe(), score: 100 }))).toBe("EV002");
    });
    it("ecart d'un seul dixieme", async () => {
      const { id, revision } = await brouillonPret();
      const juste = resultatDe();
      expect(await code(soumettre("evalA", [uA], id, revision, { ...juste, score: juste.score + 0.1 }))).toBe("EV002");
    });
    it("niveaux perimes : resultat calcule sur d'AUTRES niveaux que ceux de la fiche (tous a 4, la fiche est a 3)", async () => {
      const { id, revision } = await brouillonPret();
      const autres = resultatDe(Object.fromEntries(DOC.indicateurs.map((i) => [i.code, 4])));
      expect(await code(soumettre("evalA", [uA], id, revision, autres))).toBe("EV002");
    });
    it("avec des NO : un score NON renormalise est refuse", async () => {
      const { id, revision, pos } = await brouillonAvecNo();
      const juste = resultatDe(pos);
      const naif = Math.round((juste.detail.sommePoidsNiveaux / 4) * 10) / 10;
      expect(naif).not.toBe(juste.score);
      expect(await code(soumettre("evalA", [uA], id, revision, { ...juste, score: naif }))).toBe("EV002");
    });
    it("classe inconnue de la version du referentiel (controle de DONNEE, distinct du score)", async () => {
      const { id, revision } = await brouillonPret();
      expect(await code(soumettre("evalA", [uA], id, revision, { ...resultatDe(), classe: "Z" }))).toBe("EV002");
    });
    it("le score juste passe, sans et avec NO (renormalisation sur les poids observes)", async () => {
      const a = await brouillonPret();
      expect((await soumettre("evalA", [uA], a.id, a.revision, resultatDe())).statut).toBe("valide");
      const b = await brouillonAvecNo();
      const juste = resultatDe(b.pos);
      expect(juste.nonObserves.length).toBe(2);
      expect((await soumettre("evalA", [uA], b.id, b.revision, juste)).statut).toBe("valide");
    });
  });
  it("date de seance et date de saisie sont separees : le delai de 48 h court depuis la SEANCE (hors_delai enregistre, jamais bloquant)", async () => {
    const d = (await su.query(`SELECT ((now() - interval '47 hours') AT TIME ZONE 'Africa/Casablanca')::date::text AS d47, ((now() - interval '47 hours') AT TIME ZONE 'Africa/Casablanca')::time(0)::text AS h47,
                                      ((now() - interval '49 hours') AT TIME ZONE 'Africa/Casablanca')::date::text AS d49, ((now() - interval '49 hours') AT TIME ZONE 'Africa/Casablanca')::time(0)::text AS h49,
                                      ((now() - interval '21 days') AT TIME ZONE 'Africa/Casablanca')::date::text AS d21`)).rows[0];
    const run = async (date, horaire) => {
      const { id, revision } = await brouillonPret("evalA", { date, patch: { horaire } });
      return soumettre("evalA", [uA], id, revision, resultatDe());
    };
    const dans = await run(d.d47, d.h47);
    expect(dans.hors_delai).toBe(false);
    expect(Number(dans.delai_positionnement_h)).toBeGreaterThan(46.9);
    expect(Number(dans.delai_positionnement_h)).toBeLessThan(48);
    expect((await run(d.d49, d.h49)).hors_delai).toBe(true);
    const troisSemaines = await run(d.d21, "10:00");
    expect(troisSemaines.hors_delai).toBe(true); // une saisie trois semaines apres n'apparait pas conforme
    expect(Number(troisSemaines.delai_positionnement_h)).toBeGreaterThan(400);
    expect(troisSemaines.statut).toBe("valide"); // enregistree malgre tout : le document ne dit pas que c'est bloquant
  });
  it("une seance dans le futur ne se valide pas", async () => {
    const futur = (await su.query("SELECT ((now() AT TIME ZONE 'Africa/Casablanca')::date + 3)::text AS d")).rows[0].d;
    const { id, revision } = await brouillonPret("evalA", { date: futur });
    expect(await code(soumettre("evalA", [uA], id, revision, resultatDe()))).toBe("22023");
  });
});

describe("lecture seule apres validation", () => {
  it("ecriture, nouvelle soumission, UPDATE direct (meme superutilisateur), changement de mode, suppression : tous refuses", async () => {
    const { id, revision } = await brouillonPret();
    const v = await soumettre("evalA", [uA], id, revision, resultatDe());
    expect(await code(sauver("evalA", [uA], id, v.revision, { objet: "apres" }))).toBe("55006");
    expect(await code(soumettre("evalA", [uA], id, v.revision, resultatDe()))).toBe("55006");
    expect(await code(su.query("UPDATE observations SET objet = 'x' WHERE id = $1", [id]))).toBe("23001");
    expect(await code(su.query("UPDATE observations SET statut = 'brouillon' WHERE id = $1", [id]))).toBe("23001");
    expect(await code(su.query("UPDATE observations SET mode = 'differe' WHERE id = $1", [id]))).toBe("23001");
    expect(await code(su.query("DELETE FROM observations WHERE id = $1", [id]))).toBe("23001");
    expect(await code(su.query("TRUNCATE observations CASCADE"))).toBe("23001");
  });
  it("journaux d'historique et d'audit en ajout seul", async () => {
    const { id } = await brouillonPret();
    expect(await code(su.query("UPDATE observation_evenements SET motif = 'x' WHERE observation_id = $1", [id]))).toBe("23001");
    expect(await code(su.query("DELETE FROM observation_evenements WHERE observation_id = $1", [id]))).toBe("23001");
    expect(await code(su.query("UPDATE observation_etats SET revision = 9"))).toBe("23001");
    expect(await code(su.query("TRUNCATE observation_etats"))).toBe("23001");
  });
});

describe("VISIBILITE : l'auteur, plus direction pedagogique / cellule centrale dans leur perimetre", () => {
  let idA; // observation de evalA, unite A
  let idB; // observation de evalB, unite B
  beforeAll(async () => {
    idA = nouvelId();
    await creer("evalA", [uA], idA);
    idB = nouvelId();
    await creer("evalB", [uB], idB, { classe: clsB });
  });
  it("l'auteur la voit ; l'autre evaluateur de la MEME unite non", async () => {
    expect(await vues("evalA", [uA])).toContain(idA);
    expect(await vues("evalA2", [uA])).not.toContain(idA);
    expect(await vues("evalA2", [uA])).not.toContain(idB);
  });
  it("direction pedagogique : voit l'unite de son perimetre, pas celle d'une autre unite", async () => {
    expect(await vues("dirA", [uA])).toContain(idA);
    expect(await vues("dirA", [uA])).not.toContain(idB);
    expect(await vues("dirB", [uB])).toContain(idB);
    expect(await vues("dirB", [uB])).not.toContain(idA);
  });
  it("cellule centrale : voit les unites de son perimetre (deux unites : les deux)", async () => {
    expect(await vues("ccAB", [uA, uB])).toEqual(expect.arrayContaining([idA, idB]));
    expect(await vues("ccAB", [uB])).not.toContain(idA); // perimetre reduit a B par le contexte : A disparait
  });
  it("le ROLE sans le perimetre ne suffit pas, et le perimetre sans le role non plus", async () => {
    expect(await vues("dirA", [uB])).not.toContain(idA); // role dp, contexte d'unite B
    expect(await vues("dirA", [])).not.toContain(idA);
    expect(await vues("aucun", [uA])).not.toContain(idA); // perimetre A, aucun role
  });
  it("l'administrateur fonctionnel central, par ce seul role, ne voit rien (pas d'acces implicite)", async () => {
    expect(await vues("adminA", [uA, uB])).toEqual([]);
  });
  it("un utilisateur sans identite ne voit rien ; app_role n'a aucun acces aux tables", async () => {
    expect(await q(null, [uA], "SELECT id FROM v_observations")).toEqual([]);
    for (const t of ["observations", "observation_etats", "observation_evenements"]) {
      expect(await code(q("evalA", [uA], `SELECT * FROM ${t}`)), t).toBe("42501");
      expect(await code(q("evalA", [uA], `DELETE FROM ${t}`)), t).toBe("42501");
    }
    expect(await code(q("evalA", [uA], "UPDATE observations SET objet = 'x'"))).toBe("42501");
  });
  it("la direction lit mais n'ecrit pas : enregistrer, soumettre, demander la reouverture sont reserves a l'auteur", async () => {
    const cur = (await su.query("SELECT revision FROM observations WHERE id = $1", [idA])).rows[0].revision;
    expect(await code(sauver("dirA", [uA], idA, cur, { objet: "x" }))).toBe("42501");
    expect(await code(soumettre("dirA", [uA], idA, cur, resultatDe()))).toBe("42501");
    expect(await code(fn("dirA", [uA], "SELECT request_observation_reopening($1, 'motif') AS r", [idA]))).toBe("42501");
  });
});

describe("reouverture : demande motivee, autorisation par un AUTRE utilisateur habilite, audit, etat anterieur conserve", () => {
  const demander = (user, units, id, motif) => fn(user, units, "SELECT request_observation_reopening($1, $2) AS r", [id, motif]);
  const decider = (user, units, id, ok, com) => fn(user, units, "SELECT decide_observation_reopening($1, $2, $3) AS r", [id, ok, com ?? null]);

  it("cycle complet : demande -> autorisation -> brouillon -> nouvelle validation, avec audit et instantanes", async () => {
    const { id, revision } = await brouillonPret();
    const v = await soumettre("evalA", [uA], id, revision, resultatDe());
    expect(await code(demander("evalA", [uA], id, "   "))).toBe("22023"); // motif obligatoire
    expect(await demander("evalA", [uA], id, "Erreur de saisie du temps actif")).toMatchObject({ demande: true });
    expect(await code(demander("evalA", [uA], id, "encore"))).toBe("55006"); // une seule demande en attente
    expect((await q("dirA", [uA], "SELECT reouverture_demandee FROM v_observations WHERE id = $1", [id]))[0].reouverture_demandee).toBe(true);
    expect(await code(decider("evalA2", [uA], id, true))).toBe("42501"); // evaluateur : pas d'habilitation
    expect(await code(decider("dirB", [uB], id, true))).toBe("42501"); // habilite mais unite hors perimetre
    expect(await code(decider("evalA", [uA], id, true))).toBe("42501"); // l'auteur lui-meme (sans habilitation)
    expect(await decider("dirA", [uA], id, true, "Autorise : erreur materielle")).toMatchObject({ statut: "brouillon", autorise: true });
    const o = (await su.query("SELECT statut, resultat, valide_le, hors_delai, revision FROM observations WHERE id = $1", [id])).rows[0];
    expect(o).toMatchObject({ statut: "brouillon", resultat: null, valide_le: null, hors_delai: null });
    expect(o.revision).toBeGreaterThan(v.revision);
    const etats = (await su.query("SELECT cause, instantane->>'statut' AS statut FROM observation_etats WHERE observation_id = $1 ORDER BY seq", [id])).rows;
    expect(etats.map((e) => e.cause)).toEqual(["avant_soumission", "soumission", "reouverture"]);
    expect(etats[2].statut).toBe("valide"); // l'etat valide est conserve avant reouverture
    const ev = (await su.query("SELECT type, acteur_id, motif FROM observation_evenements WHERE observation_id = $1 ORDER BY seq", [id])).rows;
    expect(ev.map((e) => e.type)).toEqual(["creation", "soumission", "demande_reouverture", "reouverture_autorisee"]);
    expect(ev[2]).toMatchObject({ acteur_id: U.evalA, motif: "Erreur de saisie du temps actif" });
    expect(ev[3]).toMatchObject({ acteur_id: U.dirA, motif: "Autorise : erreur materielle" });
    const s = await sauver("evalA", [uA], id, o.revision, { temps_actif_s: 1900 });
    const v2 = await soumettre("evalA", [uA], id, s.revision, resultatDe());
    expect(v2.statut).toBe("valide");
    expect(await code(decider("dirA", [uA], id, true))).toBe("55006"); // une nouvelle reouverture exige une NOUVELLE demande
  });
  it("refus de la reouverture : l'observation reste validee, l'evenement est enregistre, la demande est close", async () => {
    const { id, revision } = await brouillonPret();
    await soumettre("evalA", [uA], id, revision, resultatDe());
    await demander("evalA", [uA], id, "Je voudrais changer un niveau");
    expect(await decider("ccAB", [uA, uB], id, false, "Motif insuffisant")).toMatchObject({ autorise: false, statut: "valide" });
    expect((await su.query("SELECT statut FROM observations WHERE id = $1", [id])).rows[0].statut).toBe("valide");
    expect((await q("evalA", [uA], "SELECT reouverture_demandee FROM v_observations WHERE id = $1", [id]))[0].reouverture_demandee).toBe(false);
    expect(await code(decider("ccAB", [uA, uB], id, true))).toBe("55006"); // plus de demande en attente
  });
  it("conditions : un brouillon ne se reouvre pas ; sans demande, pas d'autorisation ; l'auteur habilite ne s'auto-autorise pas", async () => {
    const b = await brouillonPret();
    expect(await code(demander("evalA", [uA], b.id, "motif"))).toBe("55006");
    const { id, revision } = await brouillonPret("auteurDir");
    await soumettre("auteurDir", [uA], id, revision, resultatDe());
    expect(await code(decider("dirA", [uA], id, true))).toBe("55006"); // pas de demande
    await demander("auteurDir", [uA], id, "motif");
    expect(await code(decider("auteurDir", [uA], id, true))).toBe("42501"); // habilite (dp) MAIS auteur
    expect(await decider("dirA", [uA], id, true)).toMatchObject({ autorise: true });
  });
  it("le drapeau de reouverture ne s'ouvre pas de l'exterieur : un role applicatif ne peut pas ecrire dans la table", async () => {
    const { id, revision } = await brouillonPret();
    await soumettre("evalA", [uA], id, revision, resultatDe());
    expect(await code(asApp(U.evalA, [uA], async (c) => {
      await c.query("SELECT set_config('edutrack.reouverture', 'on', true)");
      await c.query("UPDATE observations SET statut = 'brouillon' WHERE id = $1", [id]);
    }))).toBe("42501");
    expect((await su.query("SELECT statut FROM observations WHERE id = $1", [id])).rows[0].statut).toBe("valide");
  });
});
