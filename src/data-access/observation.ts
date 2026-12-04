import { withAuthenticatedContext } from "./db";
import type { Referentiel } from "../observation/calcul";

/*
 * Acces de l'ecran de saisie d'observation. Aucune table : get_observation_referentiel() (SECURITY DEFINER, utilisateur
 * authentifie requis) et les vues v_teachers / v_teacher_assignments / v_classes / v_levels, deja filtrees par perimetre (RLS).
 * Rien n'est ecrit : la persistance des observations n'est PAS encore concue (voir docs/referentiel/arbitrages-observation.md).
 */

export async function lireReferentielObservation(userId: string): Promise<Referentiel> {
  return withAuthenticatedContext(userId, async (client) => {
    const { rows } = await client.query<{ d: Referentiel }>("SELECT get_observation_referentiel() AS d");
    return rows[0].d;
  });
}

export interface AffectationObservable {
  enseignant: string; // "NOM Prenom (matricule)"
  matricule: string;
  discipline: string;
  niveau: string;
  classe: string;
}

/** Affectations visibles de l'appelant (perimetre applique par la base), pour la preparation de la seance. */
export async function lireAffectationsObservables(userId: string): Promise<AffectationObservable[]> {
  return withAuthenticatedContext(userId, async (client) => {
    const { rows } = await client.query<AffectationObservable>(
      `SELECT t.nom || ' ' || t.prenom || ' (' || t.matricule || ')' AS enseignant, t.matricule, a.discipline,
              l.name AS niveau, c.name AS classe
         FROM v_teacher_assignments a
         JOIN v_teachers t ON t.id = a.teacher_id
         JOIN v_classes c ON c.id = a.class_id
         JOIN v_levels l ON l.id = c.level_id
        ORDER BY t.nom, t.prenom, c.name, a.discipline
        LIMIT 5000`
    );
    return rows;
  });
}
