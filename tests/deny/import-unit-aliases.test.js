/*
 * Module A - resolution du libelle d'unite du canevas (import_unit_aliases,
 * resolve_import_unit, migration 18) et amorcage infra/seeds/import-unit-aliases.sql.
 *
 * CALIBRAGE (directeur de projet, 03/12/2026) : la colonne code_etablissement est une
 * liste deroulante liee a un onglet Listes - le directeur choisit, il ne tape pas. Les
 * variantes d'accent/casse/espaces ne viennent donc PAS du chemin normal. Le mode de
 * defaillance reel est le FICHIER RECONSTRUIT : valeurs collees depuis un autre classeur
 * (espaces insecables, espaces de fin, BOM), lignes hors zone validee (cellules vides),
 * fichier refait a la main (fautes, mauvaise unite, code applicatif). C'est ce que cette
 * suite cible. Rappel de la regle 4 : un libelle hors perimetre recoit EXACTEMENT le meme
 * resultat qu'un libelle inconnu.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });

const SEED = readFileSync("infra/seeds/import-unit-aliases.sql", "utf8");

// Les 13 valeurs EXACTES du canevas (fournies par le directeur de projet), -> code applicatif.
const CANEVAS = {
  "ECOLE BENGUERIR_PRIMAIRE": "BENGUERIR-PRIMAIRE",
  "ECOLE BENGUERIR_COLLEGE": "BENGUERIR-COLLEGE",
  "ECOLE BENGUERIR_LYCEE": "BENGUERIR-LYCEE",
  "ECOLE SAFI_PRIMAIRE": "SAFI-PRIMAIRE",
  "ECOLE SAFI_COLLEGE": "SAFI-COLLEGE",
  "ECOLE SAFI_LYCEE": "SAFI-LYCEE",
  "ECOLE YOUSSOUFIA_PRIMAIRE": "YOUSSOUFIA-PRIMAIRE",
  "ECOLE YOUSSOUFIA_COLLEGE": "YOUSSOUFIA-COLLEGE",
  "ECOLE YOUSSOUFIA_LYCEE": "YOUSSOUFIA-LYCEE",
  "ECOLE KHOURIBGA_COLLEGE": "KHOURIBGA-COLLEGE",
  "ECOLE KHOURIBGA_LYCEE": "KHOURIBGA-LYCEE",
  "ECOLE ELJADIDA_PRIMAIRE": "EL_JADIDA-PRIMAIRE",
  "ECOLE LAAYOUNE_PRIMAIRE": "LAAYOUNE-PRIMAIRE",
};
const CODES = Object.values(CANEVAS);

let superuser;
const unitId = {}; // code -> uuid
const createdUnits = [];

async function resolveAs(unitIds, label) {
  const c = new Client({ connectionString: process.env.APP_ROLE_DATABASE_URL });
  await c.connect();
  try {
    await c.query("BEGIN");
    if (unitIds !== null) await c.query("SELECT set_config('app.current_unit_ids', $1, true)", [unitIds.join(",")]);
    const { rows } = await c.query("SELECT resolve_import_unit($1) AS u", [label]);
    await c.query("COMMIT");
    return rows[0].u;
  } finally {
    await c.end();
  }
}
const ALL = () => CODES.map((c) => unitId[c]);
const countAliases = async () => (await superuser.query("SELECT count(*)::int AS n FROM import_unit_aliases")).rows[0].n;

beforeAll(async () => {
  superuser = new Client({ connectionString: process.env.TEST_SUPERUSER_URL });
  await superuser.connect();
  await superuser.query("DELETE FROM import_unit_aliases");
  for (const code of CODES) {
    const ins = await superuser.query(
      "INSERT INTO units (code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING RETURNING id",
      [code, code + " (test import)"]
    );
    if (ins.rowCount) createdUnits.push(ins.rows[0].id);
    unitId[code] = (await superuser.query("SELECT id FROM units WHERE code = $1", [code])).rows[0].id;
  }
  await superuser.query(SEED);
});

afterAll(async () => {
  await superuser.query("DELETE FROM import_unit_aliases");
  if (createdUnits.length) await superuser.query("DELETE FROM units WHERE id = ANY($1)", [createdUnits]);
  await superuser.end();
});

describe("amorcage (infra/seeds/import-unit-aliases.sql)", () => {
  describe("39 lignes explicites : 13 unites x (canevas, dim_classes, dim_etablissement)", () => {
    let rows;
    beforeAll(async () => {
      rows = (await superuser.query("SELECT unit_id, array_agg(source ORDER BY source) AS s FROM import_unit_aliases GROUP BY unit_id")).rows;
    });
    it("13 unites ont des alias", () => expect(rows).toHaveLength(13));
    it("chaque unite a exactement les trois sources (les unites fautives sont nommees)", () => {
      expect(rows.filter((r) => JSON.stringify(r.s) !== JSON.stringify(["canevas", "dim_classes", "dim_etablissement"])).map((r) => r.unit_id)).toEqual([]);
    });
    it("39 alias au total", async () => expect(await countAliases()).toBe(39));
  });

  it("les 13 valeurs du canevas sont presentes TELLES QUELLES", async () => {
    const { rows } = await superuser.query("SELECT alias_raw FROM import_unit_aliases WHERE source = 'canevas'");
    expect(rows.map((r) => r.alias_raw).sort()).toEqual(Object.keys(CANEVAS).sort());
  });

  it("idempotent : rejouer l'amorcage ne change rien", async () => {
    await superuser.query(SEED);
    expect(await countAliases()).toBe(39);
  });

  it("n'ecrit jamais dans source_unit_mappings (propriete de l'ETL)", async () => {
    const avant = (await superuser.query("SELECT count(*)::int AS n FROM source_unit_mappings")).rows[0].n;
    await superuser.query(SEED);
    expect((await superuser.query("SELECT count(*)::int AS n FROM source_unit_mappings")).rows[0].n).toBe(avant);
  });

  it("ECHOUE bruyamment si une unite manque (transaction annulee)", async () => {
    await superuser.query("BEGIN");
    try {
      await superuser.query("DELETE FROM import_unit_aliases WHERE unit_id = $1", [unitId["LAAYOUNE-PRIMAIRE"]]);
      await superuser.query("UPDATE units SET code = 'LAAYOUNE-PRIMAIRE-RENOMMEE' WHERE id = $1", [unitId["LAAYOUNE-PRIMAIRE"]]);
      await expect(superuser.query(SEED)).rejects.toThrow(/unites absentes.*LAAYOUNE-PRIMAIRE/);
    } finally {
      await superuser.query("ROLLBACK");
    }
    expect(await countAliases()).toBe(39);
  });

  it("ECHOUE bruyamment si une orthographe est deja affectee a une AUTRE unite", async () => {
    await superuser.query("BEGIN");
    try {
      await superuser.query("DELETE FROM import_unit_aliases WHERE unit_id = $1", [unitId["LAAYOUNE-PRIMAIRE"]]);
      await superuser.query(
        "INSERT INTO import_unit_aliases (alias_raw, unit_id, source) VALUES ('ECOLE LAAYOUNE_PRIMAIRE', $1, 'canevas')",
        [unitId["SAFI-LYCEE"]]
      );
      await expect(superuser.query(SEED)).rejects.toThrow(/deja affectee|deux unites/);
    } finally {
      await superuser.query("ROLLBACK");
    }
  });
});

describe("normalisation typographique", () => {
  it("les 13 valeurs du canevas donnent 13 cles DISTINCTES (aucune collision)", async () => {
    const { rows } = await superuser.query(
      "SELECT count(DISTINCT normalize_unit_label(v))::int AS n FROM unnest($1::text[]) v",
      [Object.keys(CANEVAS)]
    );
    expect(rows[0].n).toBe(13);
  });

  it("ELJADIDA et EL_JADIDA restent DISTINCTS (aucun rapprochement de mots)", async () => {
    const { rows } = await superuser.query(
      "SELECT normalize_unit_label('ECOLE ELJADIDA_PRIMAIRE') AS a, normalize_unit_label('ECOLE EL_JADIDA_PRIMAIRE') AS b"
    );
    expect(rows[0].a).not.toBe(rows[0].b);
  });

  it("vide, espaces seuls, separateurs seuls : jamais une cle (NULL)", async () => {
    const { rows } = await superuser.query(
      `SELECT normalize_unit_label(v) AS k FROM unnest(ARRAY[NULL, '', '   ', E'\\u00A0', E'\\uFEFF', '___', '-']::text[]) v`
    );
    expect(rows.every((r) => r.k === null)).toBe(true);
  });
});

describe("FICHIER RECONSTRUIT - valeurs collees depuis un autre classeur (resolvent, meme unite)", () => {
  const cible = "SAFI-LYCEE";
  const NBSP = " ";
  const cas = {
    "espace de fin": "ECOLE SAFI_LYCEE ",
    "espace de tete": " ECOLE SAFI_LYCEE",
    "tabulation de fin": "ECOLE SAFI_LYCEE\t",
    "espace insecable devant": `${NBSP}ECOLE SAFI_LYCEE`,
    "espace insecable au milieu": `ECOLE${NBSP}SAFI_LYCEE`,
    "espace insecable de fin": `ECOLE SAFI_LYCEE${NBSP}`,
    "espace de largeur nulle": "ECOLE​ SAFI_LYCEE",
    "BOM en tete (premiere cellule d'un CSV)": "﻿ECOLE SAFI_LYCEE",
    "double espace": "ECOLE  SAFI_LYCEE",
    "tout en minuscules": "ecole safi_lycee",
    "forme dim_etablissement (accents)": "ÉCOLE SAFI_LYCÉE",
    "forme dim_classes (soulignes)": "ECOLE_SAFI_LYCEE",
    "retour a la ligne dans la cellule": "ECOLE\nSAFI_LYCEE",
  };
  it.each(Object.entries(cas))("%s", async (_nom, label) => {
    expect(await resolveAs(ALL(), label)).toBe(unitId[cible]);
  });
  it("chacune des 13 valeurs exactes resout vers sa propre unite", async () => {
    for (const [label, code] of Object.entries(CANEVAS)) expect(await resolveAs(ALL(), label), label).toBe(unitId[code]);
  });
});

describe("FICHIER RECONSTRUIT - lignes hors zone validee et fichier refait a la main (INCONNU => NULL)", () => {
  // Perimetre = les 13 unites : un NULL ne peut venir QUE d'un libelle inconnu.
  const cas = {
    "cellule vide (hors zone validee)": "",
    "cellule d'espaces": "   ",
    "cellule NULL": null,
    "prefixe seul": "ECOLE",
    "ville seule": "ECOLE SAFI",
    "faute de frappe sur le cycle": "ECOLE SAFI_LYCE",
    "pluriel": "ECOLE SAFI_PRIMAIRES",
    "EL_JADIDA au lieu de ELJADIDA (aucun rapprochement)": "ECOLE EL_JADIDA_PRIMAIRE",
    "forme valide pour une unite qui n'existe pas": "ECOLE LAAYOUNE_COLLEGE",
    "Khouribga n'a pas de primaire": "ECOLE KHOURIBGA_PRIMAIRE",
    "code applicatif colle depuis un export de l'application": "LAAYOUNE-PRIMAIRE",
    "sans le prefixe ECOLE": "SAFI_LYCEE",
    "debut de formule de tableur": "=ECOLE SAFI_LYCEE",
    "texte d'injection SQL": "ECOLE SAFI_LYCEE'; DROP TABLE units;--",
    "100 000 caracteres": "X".repeat(100_000),
    "autre langue/emoji": "🏫 مدرسة",
  };
  it.each(Object.entries(cas))("%s", async (_nom, label) => {
    expect(await resolveAs(ALL(), label)).toBeNull();
  });
  it("les tables sont intactes apres le texte d'injection", async () => {
    expect((await superuser.query("SELECT count(*)::int AS n FROM units WHERE code = ANY($1)", [CODES])).rows[0].n).toBe(13);
  });
});

describe("regle 4 - hors perimetre == inconnu, a l'identique", () => {
  const A = "LAAYOUNE-PRIMAIRE";
  it("perimetre = {Laayoune} : seule Laayoune resout ; les 12 autres donnent NULL", async () => {
    for (const [label, code] of Object.entries(CANEVAS)) {
      const r = await resolveAs([unitId[A]], label);
      if (code === A) expect(r, label).toBe(unitId[A]);
      else expect(r, label).toBeNull();
    }
  });
  describe("un libelle d'une unite HORS perimetre recoit la meme valeur qu'un libelle INCONNU (null === null, sans erreur)", () => {
    let horsPerimetre, inconnu;
    beforeAll(async () => {
      horsPerimetre = await resolveAs([unitId[A]], "ECOLE SAFI_LYCEE"); // existe, mais pas pour ce directeur
      inconnu = await resolveAs([unitId[A]], "ECOLE SAFI_LYCE"); // n'existe pas
    });
    it("l'unite hors perimetre donne null", () => expect(horsPerimetre).toBeNull());
    it("le libelle inconnu donne null", () => expect(inconnu).toBeNull());
    it("les deux reponses sont indiscernables", () => expect(horsPerimetre).toBe(inconnu));
  });
  it("sans perimetre (aucun grant) : tout donne NULL, meme les libelles valides", async () => {
    expect(await resolveAs([], "ECOLE LAAYOUNE_PRIMAIRE")).toBeNull();
    expect(await resolveAs(null, "ECOLE LAAYOUNE_PRIMAIRE")).toBeNull();
  });
  describe("contexte de perimetre INVALIDE : meme erreur pour un libelle connu, inconnu ou vide (pas de sonde)", () => {
    const r = {};
    const erreur = async (label) => {
      const c = new Client({ connectionString: process.env.APP_ROLE_DATABASE_URL });
      await c.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT set_config('app.current_unit_ids', 'pas-un-uuid', true)");
        await c.query("SELECT resolve_import_unit($1)", [label]);
        return "aucune erreur";
      } catch (e) {
        return e.message;
      } finally {
        await c.end();
      }
    };
    beforeAll(async () => {
      r.connu = await erreur("ECOLE SAFI_LYCEE");
      r.inconnu = await erreur("ECOLE SAFI_LYCE");
      r.vide = await erreur("");
    });
    it("un libelle connu echoue avec un contexte invalide", () => expect(r.connu).not.toBe("aucune erreur"));
    it("un libelle inconnu donne la MEME erreur", () => expect(r.inconnu).toBe(r.connu));
    it("un libelle vide donne la MEME erreur", () => expect(r.vide).toBe(r.connu));
  });
});

describe("integrite et privileges", () => {
  it("une cle normalisee ne peut pas designer deux unites (declencheur)", async () => {
    await expect(
      superuser.query(
        "INSERT INTO import_unit_aliases (alias_raw, unit_id, source) VALUES ('ecole  laayoune_primaire', $1, 'canevas')",
        [unitId["SAFI-LYCEE"]]
      )
    ).rejects.toThrow(/deux unites differentes/);
    expect(await countAliases()).toBe(39);
  });

  it("app_role, etl_loader_role, test_rls_probe : aucun droit sur la table (A1)", async () => {
    for (const role of ["app_role", "etl_loader_role", "test_rls_probe"])
      for (const priv of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES"]) {
        const { rows } = await superuser.query("SELECT has_table_privilege($1, 'import_unit_aliases', $2) AS ok", [role, priv]);
        expect(rows[0].ok, `${role} ${priv}`).toBe(false);
      }
  });

  describe("app_role n'a EXECUTE que sur resolve_import_unit ; PUBLIC n'a rien", () => {
    const a = (f) => superuser.query("SELECT has_function_privilege('app_role', $1, 'EXECUTE') AS ok", [f]).then((r) => r.rows[0].ok);
    it("app_role peut executer resolve_import_unit", async () => expect(await a("resolve_import_unit(text)")).toBe(true));
    it("app_role ne peut pas executer normalize_unit_label", async () => expect(await a("normalize_unit_label(text)")).toBe(false));
    it("app_role ne peut pas executer import_unit_aliases_check_key", async () => expect(await a("import_unit_aliases_check_key()")).toBe(false));
    it.each(["resolve_import_unit", "normalize_unit_label", "import_unit_aliases_check_key"])("%s : PUBLIC n'a pas EXECUTE", async (nom) => {
      const { rows } = await superuser.query("SELECT proacl::text AS acl FROM pg_proc WHERE proname = $1", [nom]);
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) expect(r.acl).not.toMatch(/(^|[{,])=X\//);
    });
  });

  it("l'ETL n'a aucun lien avec la table : etl_loader_role ne peut pas appeler la resolution", async () => {
    const { rows } = await superuser.query(
      "SELECT has_function_privilege('etl_loader_role', 'resolve_import_unit(text)', 'EXECUTE') AS ok"
    );
    expect(rows[0].ok).toBe(false);
  });
});
