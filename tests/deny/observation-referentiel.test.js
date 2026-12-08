/*
 * Referentiel d'observation versionne (migration 20) : publication, lecture, immutabilite, droits (A1).
 * Module/comportement teste : publish_observation_referentiel / get_observation_referentiel + triggers d'immutabilite.
 * Aucun test existant pour ces objets. Consigne du directeur de projet : « Code le schema de facon que les descripteurs
 * soient des donnees, pas du texte en dur ».
 * Chaque test se deroule dans une transaction ANNULEE (les versions sont immuables : rien ne doit rester dans la base de test).
 * Le moteur de calcul est rejoue sur le referentiel RELU EN BASE avec les memes cas de controle que calcul.test.js.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import dotenv from "dotenv";
import { evaluer } from "../../src/observation/calcul.ts";
dotenv.config({ path: ".env.test" });

const DOC = JSON.parse(readFileSync("docs/referentiel/referentiel-gdgsr-v1.json", "utf8"));
const USER = "00000000-0000-0000-0000-0000000000aa";
let c;

beforeAll(async () => {
  c = new Client({ connectionString: process.env.SCHEMA_OWNER_DATABASE_URL });
  await c.connect();
});
afterAll(async () => {
  await c.end();
});

/** Execute fn dans une transaction annulee, avec un utilisateur courant. */
async function enTransaction(fn) {
  await c.query("BEGIN");
  try {
    await c.query("SELECT set_config('app.current_user_id', $1, true)", [USER]);
    return await fn();
  } finally {
    await c.query("ROLLBACK");
  }
}
const publier = (doc) => c.query("SELECT publish_observation_referentiel($1::jsonb) AS id", [JSON.stringify(doc)]);
// get_observation_referentiel appartient a app_functions_owner : edutrack_schema_owner ne peut plus l'appeler (c'est voulu) ;
// on la lit sous le role proprietaire des fonctions, dans la meme transaction que la publication
const lire = async (v = null) => {
  await c.query("SET LOCAL ROLE app_functions_owner");
  const d = (await c.query("SELECT get_observation_referentiel($1) AS d", [v])).rows[0].d; // en cas d'erreur, le ROLLBACK TO SAVEPOINT du test annule aussi le role
  await c.query("RESET ROLE");
  return d;
};
const clone = () => JSON.parse(JSON.stringify(DOC));
const refuse = async (doc, motif) => {
  await c.query("SAVEPOINT s");
  await expect(publier(doc)).rejects.toThrow(motif);
  await c.query("ROLLBACK TO SAVEPOINT s");
};

describe("publication et relecture", () => {
  const relu = async () => enTransaction(async () => { await publier(DOC); return lire(DOC.version.code); });
  it("le referentiel relu en base : le code de version est celui du fichier", async () => expect((await relu()).version.code).toBe(DOC.version.code));
  it("le referentiel relu en base : l'empreinte du document est celle du fichier", async () => expect((await relu()).version.document_sha256).toBe(DOC.version.document_sha256));
  it.each(["niveaux", "domaines", "classes", "parametres", "indicateurs", "mesures", "lacunes_mesures"])("le referentiel relu en base est identique au fichier publie : %s", async (cle) => {
    expect((await relu())[cle]).toEqual(DOC[cle]);
  });
  it("le referentiel relu en base : le minimum annuel d'observations reste non arbitre (null)", async () => expect((await relu()).parametres.observations_annuelles_minimum).toBeNull());

  const moteurSurBase = async (f) => enTransaction(async () => {
    await publier(DOC);
    const ref = await lire(DOC.version.code);
    const tous = (n) => Object.fromEntries(ref.indicateurs.map((i) => [i.code, n]));
    return f(ref, tous);
  });
  it("le moteur sur le referentiel relu EN BASE : tous les niveaux donnent 25, 50, 75, 100", async () => {
    await moteurSurBase((ref, tous) => expect([1, 2, 3, 4].map((n) => evaluer(ref, tous(n)).score)).toEqual([25, 50, 75, 100]));
  });
  it("le moteur sur le referentiel relu EN BASE : l'exemple du document donne 63,5 / C", async () => {
    const exemple = { I1: 3, I2: 2, I3: 3, I4: 3, I5: 2, I6: 2, I7: 3, I8: 2, I9: 2, I10: 3, I11: 3, I12: 3, I13: 2 };
    await moteurSurBase((ref) => expect(evaluer(ref, exemple)).toMatchObject({ score: 63.5, classe: "C" }));
  });
  it("le moteur sur le referentiel relu EN BASE : tout a 4 sauf I6 a 1 donne 95,5 / C", async () => {
    await moteurSurBase((ref, tous) => expect(evaluer(ref, { ...tous(4), I6: 1 })).toMatchObject({ score: 95.5, classe: "C" }));
  });

  const deuxVersions = async (f) => enTransaction(async () => {
    await publier(DOC);
    const v2 = clone();
    v2.version.code = "TEST-V2";
    await publier(v2);
    return f();
  });
  it("sans version demandee, la plus recemment publiee est servie", async () => {
    await deuxVersions(async () => expect((await lire()).version.code).toBe("TEST-V2"));
  });
  it("une version demandee par son code est servie, meme si une plus recente existe", async () => {
    await deuxVersions(async () => expect((await lire(DOC.version.code)).version.code).toBe(DOC.version.code));
  });
  it("une version inconnue : aucun referentiel", async () => {
    await deuxVersions(async () => {
      await c.query("SAVEPOINT s");
      await expect(lire("INCONNUE")).rejects.toThrow(/aucun referentiel/);
      await c.query("ROLLBACK TO SAVEPOINT s");
    });
  });

  it("un code de version deja publie est refuse (une version ne se remplace pas)", async () => {
    await enTransaction(async () => {
      await publier(DOC);
      await refuse(DOC, /duplicate key|unique/i);
    });
  });
});

describe("controles d'integrite : une version incoherente n'est pas publiee", () => {
  it("somme des poids != 100", async () => {
    await enTransaction(async () => {
      const d = clone();
      d.indicateurs[0].poids = 8;
      d.domaines[0].poids = 16;
      await refuse(d, /pas 100/);
    });
  });
  it("poids de domaine different de la somme de ses indicateurs", async () => {
    await enTransaction(async () => {
      const d = clone();
      d.domaines[0].poids = 14;
      d.domaines[1].poids = 31;
      await refuse(d, /differe de la somme/);
    });
  });
  it("un indicateur sans ses quatre descripteurs", async () => {
    await enTransaction(async () => {
      const d = clone();
      delete d.indicateurs[2].descripteurs["3"];
      await refuse(d, /4 attendus/);
    });
  });
  it("aucune classe de plancher 0", async () => {
    await enTransaction(async () => {
      const d = clone();
      d.classes = d.classes.filter((x) => x.code !== "D");
      await refuse(d, /plancher 0/);
    });
  });
  it("document nul ou parametres absents", async () => {
    await enTransaction(async () => {
      await c.query("SAVEPOINT s");
      await expect(c.query("SELECT publish_observation_referentiel(NULL)")).rejects.toThrow(/invalide/);
      await c.query("ROLLBACK TO SAVEPOINT s");
      const d = clone();
      delete d.parametres;
      await refuse(d, /null value|parametres/i);
    });
  });
});

describe("immutabilite : une version publiee ne change jamais", () => {
  it.each([
    ["observation_indicateurs", "UPDATE observation_indicateurs SET poids = poids"],
    ["observation_descripteurs", "UPDATE observation_descripteurs SET texte = texte || 'x'"],
    ["observation_classes", "UPDATE observation_classes SET score_min = 0"],
    ["observation_parametres", "UPDATE observation_parametres SET max_no = 9"],
    ["observation_referentiel_versions", "UPDATE observation_referentiel_versions SET libelle = 'x'"],
    ["observation_descripteurs (DELETE)", "DELETE FROM observation_descripteurs"],
    ["observation_illustrations (TRUNCATE)", "TRUNCATE observation_illustrations"],
  ])("%s : modification refusee, meme pour le proprietaire", async (_n, sql) => {
    await enTransaction(async () => {
      await publier(DOC);
      await c.query("SAVEPOINT s");
      await expect(c.query(sql)).rejects.toThrow(/immuable/);
      await c.query("ROLLBACK TO SAVEPOINT s");
    });
  });
});

describe("droits (A1) : app_role ne lit que par la fonction, ne publie pas", () => {
  it("app_role : aucun privilege de table sur le referentiel, EXECUTE sur la lecture seulement", async () => {
    const r = await c.query(
      `SELECT t, has_table_privilege('app_role', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS tbl
         FROM unnest($1::text[]) AS t`,
      [["observation_referentiel_versions", "observation_niveaux", "observation_domaines", "observation_indicateurs", "observation_descripteurs", "observation_illustrations", "observation_classes", "observation_parametres", "observation_mesures", "observation_mesure_options"]]
    );
    expect(r.rows.filter((x) => x.tbl)).toEqual([]);
    const f = await c.query(
      `SELECT has_function_privilege('app_role', 'publish_observation_referentiel(jsonb)', 'EXECUTE') AS pub,
              has_function_privilege('app_role', 'get_observation_referentiel(text, uuid)', 'EXECUTE') AS lec,
              has_function_privilege('public', 'publish_observation_referentiel(jsonb)', 'EXECUTE') AS pub_public`
    );
    expect(f.rows[0]).toEqual({ pub: false, lec: true, pub_public: false });
  });

  it.each([
    ["lecture du referentiel refusee (42501)", (a) => a.query("SELECT get_observation_referentiel()")],
    ["publication refusee (42501)", (a) => a.query("SELECT publish_observation_referentiel($1::jsonb)", [JSON.stringify(DOC)])],
    ["lecture directe d'une table refusee (42501)", (a) => a.query("SELECT * FROM observation_indicateurs")],
  ])("app_role sans utilisateur authentifie : %s", async (_n, appel) => {
    const a = new Client({ connectionString: process.env.APP_ROLE_DATABASE_URL });
    await a.connect();
    try {
      await expect(appel(a)).rejects.toMatchObject({ code: "42501" });
    } finally {
      await a.end();
    }
  });

  it("lecture sans utilisateur courant, y compris par le proprietaire : refusee", async () => {
    await c.query("BEGIN");
    try {
      await publier(DOC);
      await c.query("SAVEPOINT s");
      await expect(lire()).rejects.toMatchObject({ code: "42501" });
      await c.query("ROLLBACK TO SAVEPOINT s");
    } finally {
      await c.query("ROLLBACK");
    }
  });
});
