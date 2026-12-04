import { withAuthenticatedContext } from "./db";

/*
 * Acces de l'ecran d'import des affectations. Aucune table : v_my_roles (vue) et les deux fonctions SECURITY DEFINER
 * accordees a app_role, qui controlent ELLES-MEMES le role (acces refuse, 42501, sinon). Le role lu ici sert a l'AFFICHAGE
 * (403 propre) ; il n'est pas l'autorisation : celle-ci est dans la base.
 */

export const ROLE_ADMIN_CENTRAL = "admin_fonctionnel_central";

export interface LigneAnalyse {
  ligne: number;
  motif: string;
  detail: string;
}

/** Rapport rendu par la base : AUCUN nom d'enseignant n'y figure. */
export interface RapportBase {
  lignes: number;
  quarantaine: LigneAnalyse[];
  avertissements: LigneAnalyse[];
  a_creer: number;
  a_mettre_a_jour: number;
  inchangees: number;
  raison?: string;
  statut?: "applique" | "refuse";
  import_id?: string;
}

export async function estAdministrateurCentral(userId: string): Promise<boolean> {
  return withAuthenticatedContext(userId, async (client) => {
    const { rows } = await client.query("SELECT 1 FROM v_my_roles WHERE role = $1", [ROLE_ADMIN_CENTRAL]);
    return rows.length > 0;
  });
}

export async function apercuAffectations(userId: string, lignes: unknown[]): Promise<RapportBase> {
  return withAuthenticatedContext(userId, async (client) => {
    const { rows } = await client.query<{ r: RapportBase }>("SELECT preview_assignment_import($1::jsonb) AS r", [JSON.stringify(lignes)]);
    return rows[0].r;
  });
}

export async function appliquerAffectations(
  userId: string,
  lignes: unknown[],
  sha256: string,
  meta: Record<string, unknown>
): Promise<RapportBase> {
  return withAuthenticatedContext(userId, async (client) => {
    const { rows } = await client.query<{ r: RapportBase }>("SELECT apply_assignment_import($1::jsonb, $2, $3::jsonb) AS r", [
      JSON.stringify(lignes),
      sha256,
      JSON.stringify(meta),
    ]);
    return rows[0].r;
  });
}
