/*
 * Enveloppes minces autour des fonctions SECURITY DEFINER de la
 * structure de chargement (migrations 15/16). Ne prennent et ne
 * manipulent QUE studentCode (le code opaque) - jamais codeMassar, qui
 * ne doit jamais atteindre ce fichier. Un appelant qui passerait
 * codeMassar ici par erreur violerait le type (string) silencieusement
 * au niveau TypeScript - la garantie reelle est le signal de la fonction
 * SQL elle-meme (aucun parametre p_code_massar n'existe), verifiee par
 * tests/deny/etl-job-pseudonymization-boundary.test.js.
 */
import type { QueryableClient } from "./types";

export async function startSchoolYearReload(loader: QueryableClient, schoolYear: string): Promise<string> {
  const { rows } = await loader.query<{ start_school_year_reload: string }>(
    "SELECT start_school_year_reload($1) AS start_school_year_reload",
    [schoolYear]
  );
  return rows[0].start_school_year_reload;
}

export interface LoadGradeInput {
  runId: string;
  schoolYear: string;
  sourceUnitCode: string | null;
  levelCode: string | null;
  className: string | null;
  studentCode: string;
  subjectCode: string;
  periodCode: string | null;
  gradeValue: number | null;
  gradeScale: number | null;
  sourceRowVersion: string | null;
  sourceUpdatedAt: Date | null;
}

export async function loadGrade(loader: QueryableClient, input: LoadGradeInput): Promise<void> {
  await loader.query(
    `SELECT load_grade($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      input.runId,
      input.schoolYear,
      input.sourceUnitCode,
      input.levelCode,
      input.className,
      input.studentCode,
      input.subjectCode,
      input.periodCode,
      input.gradeValue,
      input.gradeScale,
      input.sourceRowVersion,
      input.sourceUpdatedAt,
    ]
  );
}

export type AverageKind = "subject" | "general";

/*
 * average_kind decide la nature de la ligne (decision du directeur de
 * projet, 2026-11-27, migration 20261127000017) :
 * moyennes_semestrielles_officielles porte la moyenne GENERALE du
 * semestre, sans dimension matiere - subjectCode doit alors etre null.
 * Une moyenne "subject" exige l'inverse. La contrainte reelle vit en
 * base (CHECK), pas ici - ce type n'est qu'une aide, pas la garantie.
 */
export interface LoadStudentAverageInput {
  runId: string;
  schoolYear: string;
  sourceUnitCode: string | null;
  levelCode: string | null;
  className: string | null;
  studentCode: string;
  averageKind: AverageKind;
  subjectCode: string | null;
  periodCode: string | null;
  averageValue: number;
  passThreshold: number | null;
}

export async function loadStudentAverage(loader: QueryableClient, input: LoadStudentAverageInput): Promise<void> {
  await loader.query(
    `SELECT load_student_average($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      input.runId,
      input.schoolYear,
      input.sourceUnitCode,
      input.levelCode,
      input.className,
      input.studentCode,
      input.averageKind,
      input.subjectCode,
      input.periodCode,
      input.averageValue,
      input.passThreshold,
    ]
  );
}

export async function finishSchoolYearReload(loader: QueryableClient, runId: string): Promise<void> {
  await loader.query("SELECT finish_school_year_reload($1)", [runId]);
}

export async function failSchoolYearReload(loader: QueryableClient, runId: string): Promise<void> {
  await loader.query("SELECT fail_school_year_reload($1)", [runId]);
}
