/*
 * Lecture depuis la source, colonne par colonne, exactement le
 * perimetre accorde par infra/prod-etl-reader/003-grants.sql (jamais
 * plus). code_massar est lu ICI et nulle part plus loin dans le job
 * sans passer par la frontiere de pseudonymisation (pseudonymize.ts).
 *
 * annee_scolaire/etablissement/niveau/classe sur notes_matieres
 * n'etaient PAS accordes avant la construction de ce fichier - trouve
 * en ecrivant cette requete, corrige dans 003-grants.sql (point 9) et
 * dans le gabarit local avant jour 2. Voir
 * docs/architecture/adr-0003-structure-de-chargement-etl.md.
 */
import type { QueryableClient, SourceGradeRow, SourceAverageRow } from "./types";

/*
 * sourceUnitCode (optionnel, retro-compatible - omis ou undefined, le
 * comportement est inchange) : filtre la lecture ELLE-MEME par
 * etablissement, pas un filtrage apres coup - demande explicite du
 * directeur de projet (27/11/2026, premier chargement pilote) pour ne
 * jamais faire transiter en memoire les lignes d'unites hors perimetre.
 * La valeur doit etre le code EXACT de dim_classes.etablissement (le
 * namespace source, pas le code unite applicative - voir la note sur
 * les deux espaces de noms dans
 * docs/phase7/dossier-premier-chargement-reel.md, section 4.1).
 */
export async function readSourceGrades(
  source: QueryableClient,
  schoolYear: string,
  sourceUnitCode?: string
): Promise<SourceGradeRow[]> {
  const conditions = ["annee_scolaire = $1"];
  const params: unknown[] = [schoolYear];
  if (sourceUnitCode) {
    conditions.push(`etablissement = $${params.length + 1}`);
    params.push(sourceUnitCode);
  }
  const { rows } = await source.query<SourceGradeRow>(
    `SELECT code_massar AS "codeMassar",
            annee_scolaire AS "schoolYear",
            etablissement AS "sourceUnitCode",
            niveau AS "levelCode",
            classe AS "className",
            code_matiere AS "subjectCode",
            code_periode AS "periodCode",
            note AS "gradeValue",
            note_sur AS "gradeScale",
            id_note::text AS "sourceRowVersion",
            updated_at AS "sourceUpdatedAt"
     FROM notes_matieres
     WHERE ${conditions.join(" AND ")}`,
    params
  );
  return rows;
}

/*
 * moyennes_semestrielles_officielles n'a PAS sa propre colonne
 * etablissement - l'unite se resout par jointure sur dim_classes
 * (code_massar + annee_scolaire), confirme par le directeur de projet
 * (point 1, docs/phase7/dossier-role-lecture-production.md).
 */
export async function readSourceAverages(
  source: QueryableClient,
  schoolYear: string,
  sourceUnitCode?: string
): Promise<SourceAverageRow[]> {
  const conditions = ["m.annee_scolaire = $1"];
  const params: unknown[] = [schoolYear];
  if (sourceUnitCode) {
    conditions.push(`dc.etablissement = $${params.length + 1}`);
    params.push(sourceUnitCode);
  }
  const { rows } = await source.query<SourceAverageRow>(
    `SELECT m.code_massar AS "codeMassar",
            m.annee_scolaire AS "schoolYear",
            dc.etablissement AS "sourceUnitCode",
            m.niveau AS "levelCode",
            m.classe AS "className",
            m.semestre AS "periodCode",
            m.moyenne_officielle AS "averageValue",
            NULL::numeric AS "passThreshold"
     FROM moyennes_semestrielles_officielles m
     JOIN dim_classes dc ON dc.code_massar = m.code_massar AND dc.annee_scolaire = m.annee_scolaire
     WHERE ${conditions.join(" AND ")}`,
    params
  );
  return rows;
}
