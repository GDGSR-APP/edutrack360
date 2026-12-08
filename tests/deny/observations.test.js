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

/** une table de cas INDEPENDANTS : un test par cas, jamais une suite d'assertions dont la premiere masque les suivantes */
const chacun = (cas) => cas.forEach(([nom, f]) => it(nom, f));

const creer = (user, units, id, o = {}) =>
  fn(user, units, "SELECT create_observation($1, $2, $3, $4, $5, $6, $7) AS r", [id, o.classe ?? clsA, o.enseignant ?? teacher, o.discipline ?? "Francais", o.mode ?? "direct", o.date ?? hier, "horaire" in o ? o.horaire : "09:00"]);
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
  describe("un evaluateur cree une observation", () => {
    let id, r, row;
    beforeAll(async () => {
      id = nouvelId();
      r = await creer("evalA", [uA], id, { mode: "differe" });
      row = (await su.query("SELECT o.*, v.code AS version FROM observations o JOIN observation_referentiel_versions v ON v.id = o.referentiel_version_id WHERE o.id = $1", [id])).rows[0];
    });
    it("rend l'identifiant, la revision 1, le statut brouillon et le mode", () => expect(r).toMatchObject({ id, revision: 1, statut: "brouillon", mode: "differe" }));
    it("enregistre le mode, l'unite (lue de la classe), l'auteur, la version du referentiel et le statut", () => expect(row).toMatchObject({ mode: "differe", unit_id: uA, evaluateur_id: U.evalA, version: VERSION, statut: "brouillon" }));
    it("la date de saisie est l'horloge du serveur", () => expect(row.saisie_le).toBeInstanceOf(Date));
  });
  describe("rejouer la creation avec le meme identifiant", () => {
    let id, a, b;
    beforeAll(async () => {
      id = nouvelId();
      a = await creer("evalA", [uA], id);
      b = await creer("evalA", [uA], id);
    });
    it("est idempotent : meme identifiant, meme revision", () => expect(b).toMatchObject({ id, revision: a.revision }));
    it("n'enregistre qu'un seul evenement de creation", async () => expect((await su.query("SELECT count(*)::int n FROM observation_evenements WHERE observation_id = $1 AND type = 'creation'", [id])).rows[0].n).toBe(1));
    it("un autre utilisateur sur cet identifiant est refuse", async () => expect(await code(creer("evalA2", [uA], id))).toBe("42501"));
  });
  chacun([
    ["refus : la cellule centrale ne cree pas", async () => expect(await code(creer("ccAB", [uA, uB], nouvelId()))).toBe("42501")],
    ["refus : l'administrateur central ne cree pas", async () => expect(await code(creer("adminA", [uA], nouvelId()))).toBe("42501")],
    ["refus : sans aucun role", async () => expect(await code(creer("aucun", [uA], nouvelId()))).toBe("42501")],
    ["refus : classe de l'unite A, perimetre B", async () => expect(await code(creer("evalB", [uB], nouvelId(), { classe: clsA }))).toBe("42501")],
    ["refus : affectation inconnue (discipline)", async () => expect(await code(creer("evalA", [uA], nouvelId(), { discipline: "Arabe" }))).toBe("22023")],
    ["refus : mode inconnu", async () => expect(await code(creer("evalA", [uA], nouvelId(), { mode: "papier" }))).toBe("22023")],
    ["refus : sans heure de debut (la fiche n'existe jamais sans heure)", async () => expect(await code(creer("evalA", [uA], nouvelId(), { horaire: null }))).toBe("22023")],
    ["refus : l'ancienne signature sans heure n'existe plus", async () => expect(await code(q("evalA", [uA], "SELECT create_observation($1,$2,$3,'Francais','direct',current_date)", [nouvelId(), clsA, teacher]))).toBe("42883")],
    ["refus : effacer l'heure d'une fiche existante (NOT NULL)", async () => {
      const { id, revision } = await brouillonPret("evalA");
      expect(await code(sauver("evalA", [uA], id, revision, { horaire: null }))).toBe("23502");
    }],
    ["refus : sans identite", async () => expect(await code(q(null, null, "SELECT create_observation($1,$2,$3,'Francais','direct',current_date,'09:00')", [nouvelId(), clsA, teacher]))).toBe("42501")],
  ]);
});

describe("creation par la direction pedagogique (referentiel : directeur pedagogique, coordinateur disciplinaire ou inspecteur interne)", () => {
  describe("une direction pedagogique cree, enregistre et soumet SA propre observation", () => {
    let id, revision, v;
    beforeAll(async () => {
      ({ id, revision } = await brouillonPret("dirA"));
      v = await soumettre("dirA", [uA], id, revision, resultatDe());
    });
    it("la soumission est validee", () => expect(v.statut).toBe("valide"));
    it("l'auteur (direction) la voit", async () => expect(await vues("dirA", [uA])).toContain(id));
    it("une autre habilitee non auteur ne peut pas l'ecrire (42501)", async () => expect(await code(sauver("auteurDir", [uA], id, revision, { objet: "x" }))).toBe("42501"));
    it("un evaluateur de la meme unite ne la voit pas", async () => expect(await vues("evalA", [uA])).not.toContain(id));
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
  it.each([
    ["negatif", { temps_actif_s: -1 }, "23514"],
    ["texte non numerique", { temps_actif_s: "douze" }, "22P02"],
    ["cle inconnue (jamais ignoree)", { temps_actiff_s: 12 }, "22023"],
    ["le mode ne se modifie pas", { mode: "direct" }, "22023"],
    ["le statut ne se modifie pas", { statut: "valide" }, "22023"],
  ])("seuls les TYPES sont controles : %s est refuse", async (_n, patch, attendu) => {
    const id = nouvelId();
    const c = await creer("evalA", [uA], id);
    expect(await code(sauver("evalA", [uA], id, c.revision, patch))).toBe(attendu);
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
  describe("fiche coherente : validee", () => {
    let id, r, o, etats, evenements;
    beforeAll(async () => {
      const b = await brouillonPret();
      id = b.id;
      r = await soumettre("evalA", [uA], id, b.revision, resultatDe());
      o = (await su.query("SELECT statut, resultat, valide_par FROM observations WHERE id = $1", [id])).rows[0];
      etats = (await su.query("SELECT cause, instantane->>'statut' AS statut FROM observation_etats WHERE observation_id = $1 ORDER BY seq", [id])).rows;
      evenements = (await su.query("SELECT type FROM observation_evenements WHERE observation_id = $1 ORDER BY seq", [id])).rows.map((x) => x.type);
    });
    it("la reponse annonce valide, dans le delai", () => expect(r).toMatchObject({ statut: "valide", hors_delai: false }));
    it("le statut en base est valide", () => expect(o.statut).toBe("valide"));
    it("l'instantane du resultat porte le score, la classe et la version du referentiel", () => expect(o.resultat).toMatchObject({ score: 75, classe: "B", versionReferentiel: VERSION, provisoire: true }));
    it("le validateur est l'auteur", () => expect(o.valide_par).toBe(U.evalA));
    it("etats avant/apres : le brouillon est CONSERVE", () => expect(etats).toEqual([{ cause: "avant_soumission", statut: "brouillon" }, { cause: "soumission", statut: "valide" }]));
    it("evenements : creation puis soumission", () => expect(evenements).toEqual(["creation", "soumission"]));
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
  it.each([
    ["incomplet (I5 absent)", { positionnement: (() => { const p = { ...POS }; delete p.I5; return p; })() }],
    ["trois NO", { positionnement: { ...POS, I1: "NO", I2: "NO", I3: "NO" } }],
    ["NO sur un critique", { positionnement: { ...POS, I4: "NO" } }],
    ["niveau 1 sans fait", { positionnement: { ...POS, I6: 1 }, faits: {} }],
    ["niveau invalide", { positionnement: { ...POS, I6: 7 } }],
  ])("positionnement %s : refuse par la base aussi", async (_n, patch) => {
    const { id, revision } = await brouillonPret("evalA", { patch });
    expect(await code(soumettre("evalA", [uA], id, revision, resultatDe()))).toBe("23514");
  });
  it("positionnement : un niveau 1 avec son fait observe est accepte", async () => {
    const { id, revision } = await brouillonPret("evalA", { patch: { positionnement: { ...POS, I6: 1 }, faits: { I6: "fait" } } });
    expect((await soumettre("evalA", [uA], id, revision, resultatDe({ ...POS, I6: 1 }, { I6: "fait" }))).statut).toBe("valide");
  });
  it("mesure json absente a la soumission : refusee (rien n'est estime)", async () => {
    const sans = { ...MESURES_JSON };
    delete sans.verifications;
    const a = await brouillonPret("evalA", { patch: { mesures: sans } });
    expect(await code(soumettre("evalA", [uA], a.id, a.revision, resultatDe()))).toBe("23514");
  });
  it("mesure json a 0 : c'est une valeur, la soumission passe", async () => {
    const b = await brouillonPret("evalA", { patch: { mesures: { ...MESURES_JSON, verifications: 0 } } });
    expect((await soumettre("evalA", [uA], b.id, b.revision, resultatDe())).statut).toBe("valide");
  });
  it.each([
    ["absent (ni classe)", (id, rev) => soumettre("evalA", [uA], id, rev, { score: 99 }), "22023"],
    ["calcule avec une AUTRE version du referentiel", (id, rev) => soumettre("evalA", [uA], id, rev, { ...resultatDe(), versionReferentiel: "AUTRE" }), "22023"],
    ["revision perimee", (id, rev) => soumettre("evalA", [uA], id, rev - 1, resultatDe()), "EV001"],
  ])("le serveur fournit l'instantane : %s est refuse", async (_n, appel, attendu) => {
    const { id, revision } = await brouillonPret();
    expect(await code(appel(id, revision))).toBe(attendu);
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
  describe("date de seance et date de saisie sont separees : le delai de 48 h court depuis la SEANCE (hors_delai enregistre, jamais bloquant)", () => {
    let dans, apres49, troisSemaines;
    beforeAll(async () => {
      const d = (await su.query(`SELECT ((now() - interval '47 hours') AT TIME ZONE 'Africa/Casablanca')::date::text AS d47, ((now() - interval '47 hours') AT TIME ZONE 'Africa/Casablanca')::time(0)::text AS h47,
                                        ((now() - interval '49 hours') AT TIME ZONE 'Africa/Casablanca')::date::text AS d49, ((now() - interval '49 hours') AT TIME ZONE 'Africa/Casablanca')::time(0)::text AS h49,
                                        ((now() - interval '21 days') AT TIME ZONE 'Africa/Casablanca')::date::text AS d21`)).rows[0];
      const run = async (date, horaire) => {
        const { id, revision } = await brouillonPret("evalA", { date, patch: { horaire } });
        return soumettre("evalA", [uA], id, revision, resultatDe());
      };
      dans = await run(d.d47, d.h47);
      apres49 = await run(d.d49, d.h49);
      troisSemaines = await run(d.d21, "10:00");
    });
    it("47 h apres la seance : dans le delai", () => expect(dans.hors_delai).toBe(false));
    it("47 h apres la seance : delai enregistre superieur a 46,9 h", () => expect(Number(dans.delai_positionnement_h)).toBeGreaterThan(46.9));
    it("47 h apres la seance : delai enregistre inferieur a 48 h", () => expect(Number(dans.delai_positionnement_h)).toBeLessThan(48));
    it("49 h apres la seance : hors delai", () => expect(apres49.hors_delai).toBe(true));
    it("trois semaines apres : hors delai (n'apparait pas conforme)", () => expect(troisSemaines.hors_delai).toBe(true));
    it("trois semaines apres : delai enregistre superieur a 400 h", () => expect(Number(troisSemaines.delai_positionnement_h)).toBeGreaterThan(400));
    it("trois semaines apres : enregistree malgre tout (jamais bloquant)", () => expect(troisSemaines.statut).toBe("valide"));
  });
  it("une seance dans le futur ne se valide pas", async () => {
    const futur = (await su.query("SELECT ((now() AT TIME ZONE 'Africa/Casablanca')::date + 3)::text AS d")).rows[0].d;
    const { id, revision } = await brouillonPret("evalA", { date: futur });
    expect(await code(soumettre("evalA", [uA], id, revision, resultatDe()))).toBe("22023");
  });
});

describe("lecture seule apres validation", () => {
  describe("apres validation : ecriture, nouvelle soumission, UPDATE direct (meme superutilisateur), changement de mode, suppression : tous refuses", () => {
    let id, v;
    beforeAll(async () => {
      const b = await brouillonPret();
      id = b.id;
      v = await soumettre("evalA", [uA], id, b.revision, resultatDe());
    });
    chacun([
      ["enregistrer", async () => expect(await code(sauver("evalA", [uA], id, v.revision, { objet: "apres" }))).toBe("55006")],
      ["soumettre de nouveau", async () => expect(await code(soumettre("evalA", [uA], id, v.revision, resultatDe()))).toBe("55006")],
      ["UPDATE direct d'une colonne", async () => expect(await code(su.query("UPDATE observations SET objet = 'x' WHERE id = $1", [id]))).toBe("23001")],
      ["UPDATE direct du statut (repasser en brouillon)", async () => expect(await code(su.query("UPDATE observations SET statut = 'brouillon' WHERE id = $1", [id]))).toBe("23001")],
      ["UPDATE direct du mode", async () => expect(await code(su.query("UPDATE observations SET mode = 'differe' WHERE id = $1", [id]))).toBe("23001")],
      ["suppression d'une ligne", async () => expect(await code(su.query("DELETE FROM observations WHERE id = $1", [id]))).toBe("23001")],
      ["vidage de la table", async () => expect(await code(su.query("TRUNCATE observations CASCADE"))).toBe("23001")],
    ]);
  });
  describe("journaux d'historique et d'audit en ajout seul", () => {
    let id;
    beforeAll(async () => { id = (await brouillonPret()).id; });
    chacun([
      ["UPDATE des evenements refuse", async () => expect(await code(su.query("UPDATE observation_evenements SET motif = 'x' WHERE observation_id = $1", [id]))).toBe("23001")],
      ["suppression des evenements refusee", async () => expect(await code(su.query("DELETE FROM observation_evenements WHERE observation_id = $1", [id]))).toBe("23001")],
      ["UPDATE des etats refuse", async () => expect(await code(su.query("UPDATE observation_etats SET revision = 9"))).toBe("23001")],
      ["vidage des etats refuse", async () => expect(await code(su.query("TRUNCATE observation_etats"))).toBe("23001")],
    ]);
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
  chacun([
    ["l'auteur voit la sienne", async () => expect(await vues("evalA", [uA])).toContain(idA)],
    ["l'autre evaluateur de la MEME unite ne voit pas la fiche de l'unite", async () => expect(await vues("evalA2", [uA])).not.toContain(idA)],
    ["l'autre evaluateur ne voit pas non plus celle de l'autre unite", async () => expect(await vues("evalA2", [uA])).not.toContain(idB)],
  ]);
  chacun([
    ["direction A voit l'unite A", async () => expect(await vues("dirA", [uA])).toContain(idA)],
    ["direction A ne voit pas l'unite B", async () => expect(await vues("dirA", [uA])).not.toContain(idB)],
    ["direction B voit l'unite B", async () => expect(await vues("dirB", [uB])).toContain(idB)],
    ["direction B ne voit pas l'unite A", async () => expect(await vues("dirB", [uB])).not.toContain(idA)],
  ]);
  it("cellule centrale : voit les unites de son perimetre (deux unites : les deux)", async () => {
    expect(await vues("ccAB", [uA, uB])).toEqual(expect.arrayContaining([idA, idB]));
    expect(await vues("ccAB", [uB])).not.toContain(idA); // perimetre reduit a B par le contexte : A disparait
  });
  chacun([
    ["le role sans le perimetre : contexte d'unite B, role dp", async () => expect(await vues("dirA", [uB])).not.toContain(idA)],
    ["le role sans le perimetre : contexte d'unites vide", async () => expect(await vues("dirA", [])).not.toContain(idA)],
    ["le perimetre sans le role : perimetre A, aucun role", async () => expect(await vues("aucun", [uA])).not.toContain(idA)],
  ]);
  it("l'administrateur fonctionnel central, par ce seul role, ne voit rien (pas d'acces implicite)", async () => {
    expect(await vues("adminA", [uA, uB])).toEqual([]);
  });
  chacun([
    ["un utilisateur sans identite ne voit rien", async () => expect(await q(null, [uA], "SELECT id FROM v_observations")).toEqual([])],
    ...["observations", "observation_etats", "observation_evenements"].flatMap((t) => [
      [`app_role ne lit pas ${t}`, async () => expect(await code(q("evalA", [uA], `SELECT * FROM ${t}`))).toBe("42501")],
      [`app_role ne supprime pas dans ${t}`, async () => expect(await code(q("evalA", [uA], `DELETE FROM ${t}`))).toBe("42501")],
    ]),
    ["app_role ne modifie pas observations", async () => expect(await code(q("evalA", [uA], "UPDATE observations SET objet = 'x'"))).toBe("42501")],
  ]);
  describe("la direction lit mais n'ecrit pas : enregistrer, soumettre, demander la reouverture sont reserves a l'auteur", () => {
    let cur;
    beforeAll(async () => { cur = (await su.query("SELECT revision FROM observations WHERE id = $1", [idA])).rows[0].revision; });
    chacun([
      ["enregistrer", async () => expect(await code(sauver("dirA", [uA], idA, cur, { objet: "x" }))).toBe("42501")],
      ["soumettre", async () => expect(await code(soumettre("dirA", [uA], idA, cur, resultatDe()))).toBe("42501")],
      ["demander la reouverture", async () => expect(await code(fn("dirA", [uA], "SELECT request_observation_reopening($1, 'motif') AS r", [idA]))).toBe("42501")],
    ]);
  });
});

describe("reouverture : demande motivee, autorisation par un AUTRE utilisateur habilite, audit, etat anterieur conserve", () => {
  const demander = (user, units, id, motif) => fn(user, units, "SELECT request_observation_reopening($1, $2) AS r", [id, motif]);
  const decider = (user, units, id, ok, com) => fn(user, units, "SELECT decide_observation_reopening($1, $2, $3) AS r", [id, ok, com ?? null]);

  describe("cycle complet : demande -> autorisation -> brouillon -> nouvelle validation, avec audit et instantanes", () => {
    const r = {};
    beforeAll(async () => {
      const b = await brouillonPret();
      const id = (r.id = b.id);
      r.v = await soumettre("evalA", [uA], id, b.revision, resultatDe());
      r.motifVide = await code(demander("evalA", [uA], id, "   "));
      r.demande = await demander("evalA", [uA], id, "Erreur de saisie du temps actif");
      r.doublon = await code(demander("evalA", [uA], id, "encore"));
      r.drapeau = (await q("dirA", [uA], "SELECT reouverture_demandee FROM v_observations WHERE id = $1", [id]))[0].reouverture_demandee;
      r.evaluateur = await code(decider("evalA2", [uA], id, true));
      r.horsPerimetre = await code(decider("dirB", [uB], id, true));
      r.auteur = await code(decider("evalA", [uA], id, true));
      r.decision = await decider("dirA", [uA], id, true, "Autorise : erreur materielle");
      r.o = (await su.query("SELECT statut, resultat, valide_le, hors_delai, revision FROM observations WHERE id = $1", [id])).rows[0];
      r.etats = (await su.query("SELECT cause, instantane->>'statut' AS statut FROM observation_etats WHERE observation_id = $1 ORDER BY seq", [id])).rows;
      r.ev = (await su.query("SELECT type, acteur_id, motif FROM observation_evenements WHERE observation_id = $1 ORDER BY seq", [id])).rows;
      const sv = await sauver("evalA", [uA], id, r.o.revision, { temps_actif_s: 1900 });
      r.v2 = await soumettre("evalA", [uA], id, sv.revision, resultatDe());
      r.rejeu = await code(decider("dirA", [uA], id, true));
    });
    it("le motif est obligatoire (22023)", () => expect(r.motifVide).toBe("22023"));
    it("la demande motivee est enregistree", () => expect(r.demande).toMatchObject({ demande: true }));
    it("une seule demande en attente (55006)", () => expect(r.doublon).toBe("55006"));
    it("la direction voit le drapeau de demande", () => expect(r.drapeau).toBe(true));
    it("un evaluateur sans habilitation ne decide pas (42501)", () => expect(r.evaluateur).toBe("42501"));
    it("une direction habilitee mais hors perimetre ne decide pas (42501)", () => expect(r.horsPerimetre).toBe("42501"));
    it("l'auteur lui-meme (sans habilitation) ne decide pas (42501)", () => expect(r.auteur).toBe("42501"));
    it("l'autorisation par une direction du perimetre rouvre en brouillon", () => expect(r.decision).toMatchObject({ statut: "brouillon", autorise: true }));
    it("la fiche rouverte n'a plus de resultat, de date de validation ni de drapeau de delai", () => expect(r.o).toMatchObject({ statut: "brouillon", resultat: null, valide_le: null, hors_delai: null }));
    it("la revision a avance", () => expect(r.o.revision).toBeGreaterThan(r.v.revision));
    it("etats : avant_soumission, soumission, reouverture", () => expect(r.etats.map((e) => e.cause)).toEqual(["avant_soumission", "soumission", "reouverture"]));
    it("l'etat valide est conserve avant la reouverture", () => expect(r.etats[2].statut).toBe("valide"));
    it("evenements : creation, soumission, demande, autorisation", () => expect(r.ev.map((e) => e.type)).toEqual(["creation", "soumission", "demande_reouverture", "reouverture_autorisee"]));
    it("l'evenement de demande porte l'auteur et le motif", () => expect(r.ev[2]).toMatchObject({ acteur_id: U.evalA, motif: "Erreur de saisie du temps actif" }));
    it("l'evenement d'autorisation porte le decideur et le motif", () => expect(r.ev[3]).toMatchObject({ acteur_id: U.dirA, motif: "Autorise : erreur materielle" }));
    it("la fiche corrigee se valide de nouveau", () => expect(r.v2.statut).toBe("valide"));
    it("une nouvelle reouverture exige une NOUVELLE demande (55006)", () => expect(r.rejeu).toBe("55006"));
  });
  describe("refus de la reouverture : l'observation reste validee, l'evenement est enregistre, la demande est close", () => {
    const r = {};
    beforeAll(async () => {
      const b = await brouillonPret();
      r.id = b.id;
      await soumettre("evalA", [uA], b.id, b.revision, resultatDe());
      await demander("evalA", [uA], b.id, "Je voudrais changer un niveau");
      r.refus = await decider("ccAB", [uA, uB], b.id, false, "Motif insuffisant");
      r.statut = (await su.query("SELECT statut FROM observations WHERE id = $1", [b.id])).rows[0].statut;
      r.drapeau = (await q("evalA", [uA], "SELECT reouverture_demandee FROM v_observations WHERE id = $1", [b.id]))[0].reouverture_demandee;
      r.apres = await code(decider("ccAB", [uA, uB], b.id, true));
    });
    it("la decision de refus est rendue, la fiche reste validee", () => expect(r.refus).toMatchObject({ autorise: false, statut: "valide" }));
    it("le statut en base reste valide", () => expect(r.statut).toBe("valide"));
    it("la demande est close (plus de drapeau)", () => expect(r.drapeau).toBe(false));
    it("plus de demande en attente : une autorisation est refusee (55006)", () => expect(r.apres).toBe("55006"));
  });
  describe("conditions : un brouillon ne se reouvre pas ; sans demande, pas d'autorisation ; l'auteur habilite ne s'auto-autorise pas", () => {
    const r = {};
    beforeAll(async () => {
      const b = await brouillonPret();
      r.brouillon = await code(demander("evalA", [uA], b.id, "motif"));
      const { id, revision } = await brouillonPret("auteurDir");
      await soumettre("auteurDir", [uA], id, revision, resultatDe());
      r.sansDemande = await code(decider("dirA", [uA], id, true));
      await demander("auteurDir", [uA], id, "motif");
      r.autoAutorisation = await code(decider("auteurDir", [uA], id, true));
      r.autre = await decider("dirA", [uA], id, true);
    });
    it("un brouillon ne se reouvre pas (55006)", () => expect(r.brouillon).toBe("55006"));
    it("sans demande, pas d'autorisation (55006)", () => expect(r.sansDemande).toBe("55006"));
    it("l'auteur habilite (dp) ne s'auto-autorise pas (42501)", () => expect(r.autoAutorisation).toBe("42501"));
    it("une AUTRE direction autorise ensuite", () => expect(r.autre).toMatchObject({ autorise: true }));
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
