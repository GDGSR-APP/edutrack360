/*
 * Orchestration du rechargement complet d'une annee scolaire (Phase 7).
 *
 * Garantie d'atomicite (exigence du directeur de projet, 2026-11-26) :
 * TOUT le chargement d'un run tient dans UNE SEULE transaction Postgres
 * sur la connexion loader (BEGIN avant la premiere ligne, COMMIT apres
 * finish_school_year_reload). MVCC garantit qu'aucun lecteur
 * (app_role, via les vues) ne voit jamais un etat intermediaire : soit
 * la transaction commite entierement (toutes les unites a jour), soit
 * elle n'a jamais existe pour quiconque d'autre (rollback, ou connexion
 * perdue - Postgres annule lui-meme la transaction ouverte). Il ne peut
 * donc jamais exister d'etat ou une unite a les nouvelles donnees et une
 * autre les anciennes - verifie par execution reelle,
 * tests/deny/etl-job-atomicity.test.js.
 *
 * Fraicheur (etl_load_runs) : start_school_year_reload s'execute AVANT
 * la transaction (autocommit, visible immediatement comme "running").
 * SEUL finish_school_year_reload (dans la transaction, juste avant
 * COMMIT) pose status='success'. Deux issues d'echec, toutes deux sans
 * risque pour la fraicheur puisqu'aucune ne pose jamais 'success' :
 * (a) erreur rattrapee -> ROLLBACK puis fail_school_year_reload (hors
 * transaction, sur la meme connexion repassee en autocommit) -> status
 * passe explicitement a 'failed' ; (b) connexion perdue avant de
 * pouvoir meme faire cela -> le run reste a 'running' pour toujours,
 * egalement exclu par le filtre status='success' de
 * v_latest_successful_etl_run. Teste dans les deux cas,
 * tests/deny/etl-job-freshness.test.js.
 *
 * Chargement des moyennes (student_averages) : BRANCHE (decision du
 * directeur de projet, 2026-11-27). moyennes_semestrielles_officielles
 * porte toujours la moyenne GENERALE du semestre - jamais une moyenne
 * par matiere - donc chaque ligne lue par readSourceAverages est chargee
 * avec averageKind='general', subjectCode=null (la contrainte CHECK en
 * base, migration 20261127000017, le verifie de toute facon, meme si ce
 * fichier se trompait). Les notes ET les moyennes des DEUX natures
 * passent par la MEME transaction, les MEMES garanties d'atomicite/
 * idempotence que les notes seules avant ce changement - rien de special
 * ajoute pour les moyennes, c'est la meme boucle, juste une seconde
 * table. Idempotence des deux natures verifiee par deux executions
 * successives du run COMPLET (notes + moyennes) donnant le meme
 * resultat, tests/deny/etl-job-average-idempotency.test.js.
 */
import type { EtlClients } from "./clients";
import type { QueryableClient, SourceGradeRow, SourceAverageRow, ReloadResult } from "./types";
import { resolveStudentCode } from "./pseudonymize";
import {
  startSchoolYearReload,
  loadGrade,
  loadStudentAverage,
  finishSchoolYearReload,
  failSchoolYearReload,
} from "./loader";

export interface ReloadLogger {
  info(message: string, fields?: Record<string, string | number | null>): void;
  error(message: string, fields?: Record<string, string | number | null>): void;
}

// Logger par defaut : champs explicitement nommes et limites a des
// primitives (jamais un objet de ligne complet, jamais codeMassar) -
// structurellement, on ne peut pas passer une ligne source entiere ici
// sans casser le typage de `fields`.
export const consoleReloadLogger: ReloadLogger = {
  info(message, fields) {
    console.log(JSON.stringify({ level: "info", message, ...fields }));
  },
  error(message, fields) {
    console.error(JSON.stringify({ level: "error", message, ...fields }));
  },
};

async function safeRollback(loader: QueryableClient): Promise<void> {
  try {
    await loader.query("ROLLBACK");
  } catch {
    // Connexion deja perdue - Postgres annule lui-meme la transaction
    // ouverte, rien d'autre a faire ici.
  }
}

export async function runSchoolYearReload(
  clients: EtlClients,
  schoolYear: string,
  grades: SourceGradeRow[],
  averages: SourceAverageRow[] = [],
  logger: ReloadLogger = consoleReloadLogger
): Promise<ReloadResult> {
  const runId = await startSchoolYearReload(clients.loader, schoolYear);
  logger.info("run demarre", { runId, schoolYear, grades: grades.length, averages: averages.length });

  let processed = 0;

  try {
    await clients.loader.query("BEGIN");

    for (const row of grades) {
      const studentCode = await resolveStudentCode(clients.pseudonym, row.codeMassar);
      await loadGrade(clients.loader, {
        runId,
        schoolYear,
        sourceUnitCode: row.sourceUnitCode,
        levelCode: row.levelCode,
        className: row.className,
        studentCode,
        subjectCode: row.subjectCode,
        periodCode: row.periodCode,
        gradeValue: row.gradeValue,
        gradeScale: row.gradeScale,
        sourceRowVersion: row.sourceRowVersion,
        sourceUpdatedAt: row.sourceUpdatedAt,
      });
      processed += 1;
    }

    for (const row of averages) {
      const studentCode = await resolveStudentCode(clients.pseudonym, row.codeMassar);
      await loadStudentAverage(clients.loader, {
        runId,
        schoolYear,
        sourceUnitCode: row.sourceUnitCode,
        levelCode: row.levelCode,
        className: row.className,
        studentCode,
        averageKind: "general",
        subjectCode: null,
        periodCode: row.periodCode,
        averageValue: row.averageValue,
        passThreshold: row.passThreshold,
      });
      processed += 1;
    }

    await finishSchoolYearReload(clients.loader, runId);
    await clients.loader.query("COMMIT");

    logger.info("run reussi", { runId, schoolYear, processed });
    return { runId, status: "success", rowsProcessed: processed, quarantined: 0 };
  } catch (error) {
    await safeRollback(clients.loader);
    try {
      await failSchoolYearReload(clients.loader, runId);
    } catch {
      // La connexion est peut-etre elle-meme perdue - le run reste alors
      // a 'running', ce qui reste sans danger pour la fraicheur (ni
      // l'un ni l'autre etat n'est 'success').
    }
    logger.error("run echoue, annule", {
      runId,
      schoolYear,
      reason: error instanceof Error ? error.message : "erreur inconnue",
    });
    return { runId, status: "failed", rowsProcessed: processed, quarantined: 0 };
  }
}
