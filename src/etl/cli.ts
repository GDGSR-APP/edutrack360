/*
 * Point d'entree du job ETL. JAMAIS execute contre la production par
 * cette session - le jour 2 n'a pas eu lieu, et le premier chargement
 * reel se fera sous le controle du directeur de projet
 * (docs/phase7/dossier-role-lecture-production.md). Les 3 variables
 * d'environnement (voir config.ts) pointent, dans cette session,
 * exclusivement vers des conteneurs locaux jetables ou persistants de
 * test - jamais vers un hote de production.
 */
import { loadEtlEnv } from "./config";
import { connectEtlClients, closeEtlClients } from "./clients";
import { readSourceGrades, readSourceAverages } from "./source";
import { runSchoolYearReload } from "./run";

async function main(): Promise<void> {
  const schoolYear = process.argv[2];
  if (!schoolYear) {
    throw new Error("Usage : node cli.js <annee-scolaire, ex. 2025-2026>");
  }

  const env = loadEtlEnv();
  const clients = await connectEtlClients(env);
  try {
    const grades = await readSourceGrades(clients.source, schoolYear);
    const averages = await readSourceAverages(clients.source, schoolYear);
    const result = await runSchoolYearReload(clients, schoolYear, grades, averages);
    if (result.status === "failed") {
      process.exitCode = 1;
    }
  } finally {
    await closeEtlClients(clients);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Erreur inconnue");
  process.exitCode = 1;
});
