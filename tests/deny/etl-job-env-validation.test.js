/*
 * Exigence 4 du directeur de projet (2026-11-26) : aucun secret dans le
 * code, les 3 connexions viennent de variables d'environnement, le job
 * echoue bruyamment si l'une manque - jamais un repli silencieux.
 */
import { describe, it, expect } from "vitest";
import { loadEtlEnv } from "../../src/etl/config.ts";

describe("Job ETL - chargement de la configuration (exigence 4)", () => {
  it("echoue bruyamment si une variable manque, sans valeur par defaut", () => {
    expect(() => loadEtlEnv({})).toThrow(/manquantes/i);
  });

  it("l'erreur nomme les 3 variables manquantes par leur vrai nom", () => {
    try {
      loadEtlEnv({});
      throw new Error("aurait du echouer");
    } catch (error) {
      expect(error.message).toMatch(/ETL_SOURCE_READER_DATABASE_URL/);
      expect(error.message).toMatch(/PSEUDONYM_MAPPING_STORE_URL/);
      expect(error.message).toMatch(/ETL_LOADER_DATABASE_URL/);
    }
  });

  it("echoue encore si une seule des 3 manque, les 2 autres presentes", () => {
    expect(() =>
      loadEtlEnv({
        ETL_SOURCE_READER_DATABASE_URL: "postgresql://x",
        PSEUDONYM_MAPPING_STORE_URL: "postgresql://y",
      })
    ).toThrow(/ETL_LOADER_DATABASE_URL/);
  });

  it("une chaine vide est traitee comme manquante, pas comme une valeur valide", () => {
    expect(() =>
      loadEtlEnv({
        ETL_SOURCE_READER_DATABASE_URL: "",
        PSEUDONYM_MAPPING_STORE_URL: "postgresql://y",
        ETL_LOADER_DATABASE_URL: "postgresql://z",
      })
    ).toThrow(/ETL_SOURCE_READER_DATABASE_URL/);
  });

  it("reussit et renvoie exactement les 3 valeurs quand tout est present", () => {
    const env = loadEtlEnv({
      ETL_SOURCE_READER_DATABASE_URL: "postgresql://source",
      PSEUDONYM_MAPPING_STORE_URL: "postgresql://pseudonym",
      ETL_LOADER_DATABASE_URL: "postgresql://loader",
    });
    expect(env).toEqual({
      sourceUrl: "postgresql://source",
      pseudonymUrl: "postgresql://pseudonym",
      loaderUrl: "postgresql://loader",
    });
  });
});
