/*
 * Demande explicite du directeur de projet (27/11/2026, premier
 * chargement pilote) : readSourceGrades/readSourceAverages acceptent un
 * troisieme parametre optionnel (code unite source EXACT de
 * dim_classes.etablissement) qui filtre la LECTURE elle-meme, pas un
 * filtrage apres coup. Verifie dans les deux sens, contre une DEUXIEME
 * unite fictive ajoutee ici (le gabarit persistant n'en a qu'une) :
 * rien de l'unite visee ne manque, rien d'une autre unite n'apparait.
 * Sans le parametre, le comportement reste inchange (retro-compatible).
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

import { readSourceGrades, readSourceAverages } from "../../src/etl/source.ts";

let etlSourceReaderRole;
let sourceSuperuser;

const SECOND_UNIT = "ETAB-FAKE-2";
const SECOND_CODE_MASSAR = "MASSAR-FAKE-0002";

/**
 * Garde-fou : une variable absente ou vide ne doit JAMAIS laisser `pg` retomber sur ses valeurs par defaut (localhost:5432, utilisateur
 * du systeme). Ce test ECRIT dans la source (lignes 9001 a 9003) : sur un poste ou un Postgres ecoute sur 5432, il ecrirait dans la mauvaise base.
 */
const exigerVariables = (...noms) => {
  const manquantes = noms.filter((n) => !process.env[n]?.trim());
  if (manquantes.length) {
    throw new Error(`Variable(s) de connexion a la source absente(s) ou vide(s) : ${manquantes.join(", ")}. Aucune connexion n'est tentee (pas de repli sur localhost:5432). Voir .env.test et infra/etl-job-test/bootstrap.sh.`);
  }
};

beforeAll(async () => {
  exigerVariables("ETL_SOURCE_READER_DATABASE_URL", "ETL_SOURCE_SUPERUSER_URL");
  etlSourceReaderRole = new Client({ connectionString: process.env.ETL_SOURCE_READER_DATABASE_URL });
  await etlSourceReaderRole.connect();
  sourceSuperuser = new Client({ connectionString: process.env.ETL_SOURCE_SUPERUSER_URL });
  await sourceSuperuser.connect();

  // Une deuxieme unite, distincte de ETAB-FAKE (fixture permanente) -
  // sans elle, un test "rien d'une autre unite n'apparait" ne prouverait
  // rien (il n'y aurait qu'une seule unite a observer).
  await sourceSuperuser.query(
    `INSERT INTO public.notes_matieres
       (id_note, code_massar, code_matiere, code_periode, note, note_sur, annee_scolaire, etablissement, niveau, classe)
     VALUES (9001, $1, 'MAT-FAKE', 'P1', 10, 20, '2025-2026', $2, 'NIV-FAKE', 'CLASSE-FAKE-2')`,
    [SECOND_CODE_MASSAR, SECOND_UNIT]
  );
  await sourceSuperuser.query(
    `INSERT INTO public.moyennes_semestrielles_officielles
       (id_moyenne_sem, code_massar, moyenne_officielle, annee_scolaire, niveau, classe, semestre)
     VALUES (9002, $1, 12.0, '2025-2026', 'NIV-FAKE', 'CLASSE-FAKE-2', 'P1')`,
    [SECOND_CODE_MASSAR]
  );
  await sourceSuperuser.query(
    `INSERT INTO public.dim_classes (id, code_massar, etablissement, annee_scolaire)
     VALUES (9003, $1, $2, '2025-2026')`,
    [SECOND_CODE_MASSAR, SECOND_UNIT]
  );
});

afterAll(async () => {
  if (!sourceSuperuser) {
    // le garde-fou (ou la connexion) a echoue avant la creation du client : rien a nettoyer, et on ne masque pas la vraie cause par un TypeError
    await etlSourceReaderRole?.end().catch(() => {});
    return;
  }
  await sourceSuperuser.query(`DELETE FROM public.dim_classes WHERE id = 9003`);
  await sourceSuperuser.query(`DELETE FROM public.moyennes_semestrielles_officielles WHERE id_moyenne_sem = 9002`);
  await sourceSuperuser.query(`DELETE FROM public.notes_matieres WHERE id_note = 9001`);
  await etlSourceReaderRole.end();
  await sourceSuperuser.end();
});

describe("Filtre d'unite a la lecture source - notes_matieres (role reel etl_source_reader_role)", () => {
  it("sans filtre : les DEUX unites sont presentes (comportement inchange)", async () => {
    const rows = await readSourceGrades(etlSourceReaderRole, "2025-2026");
    const units = rows.map((r) => r.sourceUnitCode).sort();
    expect(units).toEqual(["ETAB-FAKE", SECOND_UNIT]);
  });

  it("filtre sur ETAB-FAKE : rien de ETAB-FAKE ne manque, rien de l'autre unite n'apparait", async () => {
    const rows = await readSourceGrades(etlSourceReaderRole, "2025-2026", "ETAB-FAKE");
    expect(rows).toHaveLength(1);
    expect(rows[0].sourceUnitCode).toBe("ETAB-FAKE");
    expect(rows[0].codeMassar).toBe("MASSAR-FAKE-0001");
  });

  it("filtre sur la deuxieme unite : rien ne manque, rien de ETAB-FAKE n'apparait", async () => {
    const rows = await readSourceGrades(etlSourceReaderRole, "2025-2026", SECOND_UNIT);
    expect(rows).toHaveLength(1);
    expect(rows[0].sourceUnitCode).toBe(SECOND_UNIT);
    expect(rows[0].codeMassar).toBe(SECOND_CODE_MASSAR);
  });
});

describe("Filtre d'unite a la lecture source - moyennes (superutilisateur, dim_classes RLS sans politique pour le role reel - deja documente)", () => {
  it("sans filtre : les DEUX unites sont presentes", async () => {
    const rows = await readSourceAverages(sourceSuperuser, "2025-2026");
    const units = rows.map((r) => r.sourceUnitCode).sort();
    expect(units).toEqual(["ETAB-FAKE", SECOND_UNIT]);
  });

  it("filtre sur ETAB-FAKE : rien ne manque, rien de l'autre unite n'apparait", async () => {
    const rows = await readSourceAverages(sourceSuperuser, "2025-2026", "ETAB-FAKE");
    expect(rows).toHaveLength(1);
    expect(rows[0].sourceUnitCode).toBe("ETAB-FAKE");
    expect(rows[0].codeMassar).toBe("MASSAR-FAKE-0001");
  });

  it("filtre sur la deuxieme unite : rien ne manque, rien de ETAB-FAKE n'apparait", async () => {
    const rows = await readSourceAverages(sourceSuperuser, "2025-2026", SECOND_UNIT);
    expect(rows).toHaveLength(1);
    expect(rows[0].sourceUnitCode).toBe(SECOND_UNIT);
    expect(rows[0].codeMassar).toBe(SECOND_CODE_MASSAR);
  });
});
