/*
 * Verifie que src/etl/source.ts lit reellement les colonnes ajoutees a
 * 003-grants.sql (point 9) en construisant ce job - contre le gabarit de
 * source PERSISTANT (infra/etl-job-test/bootstrap.sh), pas un mock.
 * Avant ce correctif de grants, cette lecture aurait echoue avec
 * "permission denied for column".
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

/**
 * Garde-fou : une variable absente ou vide ne doit JAMAIS laisser `pg` retomber sur ses valeurs par defaut (localhost:5432, utilisateur
 * du systeme) : sur un poste ou un Postgres ecoute sur 5432, ce test se connecterait a la mauvaise base.
 */
const exigerVariables = (...noms) => {
  const manquantes = noms.filter((n) => !process.env[n]?.trim());
  if (manquantes.length) {
    throw new Error(`Variable(s) de connexion a la source absente(s) ou vide(s) : ${manquantes.join(", ")}. Aucune connexion n'est tentee (pas de repli sur localhost:5432). Voir .env.test et infra/etl-job-test/bootstrap.sh.`);
  }
};

beforeAll(async () => {
  exigerVariables("ETL_SOURCE_READER_DATABASE_URL");
  etlSourceReaderRole = new Client({ connectionString: process.env.ETL_SOURCE_READER_DATABASE_URL });
  await etlSourceReaderRole.connect();
});

afterAll(async () => {
  await etlSourceReaderRole?.end(); // `?.` : si le garde-fou a leve, on ne masque pas son message par un TypeError
});

describe("Lecture reelle depuis le gabarit de source (point 9 de 003-grants.sql)", () => {
  it("lit annee_scolaire/etablissement/niveau/classe sur notes_matieres sans erreur de permission", async () => {
    const rows = await readSourceGrades(etlSourceReaderRole, "2025-2026");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      codeMassar: "MASSAR-FAKE-0001",
      schoolYear: "2025-2026",
      sourceUnitCode: "ETAB-FAKE",
      levelCode: "NIV-FAKE",
      className: "CLASSE-FAKE",
      subjectCode: "MAT-FAKE",
      periodCode: "P1",
    });
    expect(Number(rows[0].gradeValue)).toBe(15.5);
  });

  it("une annee scolaire sans ligne renvoie un tableau vide, pas une erreur", async () => {
    const rows = await readSourceGrades(etlSourceReaderRole, "2099-2100");
    expect(rows).toEqual([]);
  });
});

describe("Lecture reelle des moyennes - semestre inclus (point 9, suite)", () => {
  it("la lecture de moyennes_semestrielles_officielles (avec semestre) ne leve aucune erreur de permission", async () => {
    // Le gabarit local reproduit une trouvaille deliberee de
    // 004-post-check.sql : dim_classes a RLS active sans politique pour
    // etl_source_reader_role (teste "grant correct, rien de visible").
    // readSourceAverages a besoin de joindre dim_classes pour l'unite -
    // la requete REUSSIT (aucune erreur de permission : la colonne est
    // bien accordee), mais renvoie 0 ligne ICI, pour cette raison deja
    // documentee, pas une regression. A confirmer sur la vraie source si
    // dim_classes y a reellement RLS (non confirme).
    await expect(readSourceAverages(etlSourceReaderRole, "2025-2026")).resolves.toEqual([]);
  });

  it("une annee scolaire sans ligne renvoie aussi un tableau vide pour les moyennes", async () => {
    const rows = await readSourceAverages(etlSourceReaderRole, "2099-2100");
    expect(rows).toEqual([]);
  });
});
