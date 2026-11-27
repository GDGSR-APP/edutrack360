/*
 * LA FRONTIERE. Seul point du job qui voit a la fois code_massar et
 * student_code. Tout appelant, au-dela de cette fonction, ne doit plus
 * jamais manipuler code_massar - ni le stocker, ni le journaliser, ni le
 * laisser transparaitre dans un message d'erreur.
 *
 * Discipline de journalisation imposee a CE fichier et a tout appelant :
 * aucun console.log/console.error de ce module ne doit jamais inclure le
 * parametre codeMassar. Si cette fonction echoue (store de
 * pseudonymisation injoignable, par exemple), l'erreur relancee ne doit
 * porter aucune trace de la valeur - seulement le fait de l'echec.
 * Verifie par tests/deny/etl-job-pseudonymization-boundary.test.js.
 */
import type { QueryableClient } from "./types";

export async function resolveStudentCode(
  pseudonym: QueryableClient,
  codeMassar: string
): Promise<string> {
  try {
    const { rows } = await pseudonym.query<{ student_code: string }>(
      "SELECT get_or_create_student_code($1) AS student_code",
      [codeMassar]
    );
    return rows[0].student_code;
  } catch {
    // Ne JAMAIS relancer l'erreur d'origine : son message pourrait
    // echoer codeMassar (erreur de type/contrainte Postgres citant la
    // valeur en cause). Un message generique, sans la valeur.
    throw new Error("Resolution du code eleve opaque impossible (store de pseudonymisation).");
  }
}
