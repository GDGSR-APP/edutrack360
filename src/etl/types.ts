/*
 * Types partages du job ETL. Deliberement sans import de "pg" ici : ces
 * types dependent d'une interface minimale (QueryableClient), pas du
 * pilote - seul src/etl/clients.ts a besoin de "pg" pour de vrai.
 */

export interface QueryResult<T = unknown> {
  rows: T[];
}

export interface QueryableClient {
  query<T = unknown>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
}

/*
 * Une ligne de note, deja debarrassee de code_massar au moment ou elle
 * quitte la frontiere de pseudonymisation (voir pseudonymize.ts) - mais
 * ce type represente la ligne SOURCE, encore avec codeMassar, avant ce
 * passage. Ne JAMAIS faire transiter une valeur de ce type au-dela de
 * cette frontiere sans l'avoir echangee contre un studentCode.
 */
export interface SourceGradeRow {
  codeMassar: string;
  schoolYear: string;
  sourceUnitCode: string | null;
  levelCode: string | null;
  className: string | null;
  subjectCode: string;
  periodCode: string | null;
  gradeValue: number | null;
  gradeScale: number | null;
  sourceRowVersion: string | null;
  sourceUpdatedAt: Date | null;
}

export interface SourceAverageRow {
  codeMassar: string;
  schoolYear: string;
  sourceUnitCode: string | null;
  levelCode: string | null;
  className: string | null;
  // "semestre" sur moyennes_semestrielles_officielles - meme dimension
  // periods que code_periode sur notes_matieres (trouve en branchant
  // load_student_average, point 9 de 003-grants.sql).
  periodCode: string | null;
  averageValue: number;
  passThreshold: number | null;
}

export type ReloadStatus = "success" | "failed";

export interface ReloadResult {
  runId: string;
  status: ReloadStatus;
  rowsProcessed: number;
  quarantined: number;
}
