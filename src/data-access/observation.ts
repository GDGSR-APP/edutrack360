import { withAuthenticatedContext } from "./db";
import type { Referentiel } from "../observation/calcul";

/*
 * Acces de l'ecran de saisie d'observation. Aucune table : get_observation_referentiel() (SECURITY DEFINER, utilisateur
 * authentifie requis) et les vues v_teachers / v_teacher_assignments / v_classes / v_levels, deja filtrees par perimetre (RLS).
 * Ecritures : UNIQUEMENT par les cinq fonctions SECURITY DEFINER de la migration 21 (create / save / submit / request / decide),
 * qui controlent ELLES-MEMES identite, role, perimetre et statut. Lectures : la vue v_observations (auteur, ou direction
 * pedagogique / cellule centrale dans leur perimetre) ; jamais une table. Les erreurs de la base sont traduites en ErreurObservation.
 */

/** Sans critere : la version la plus recente. `versionId` est la CLE (une fiche porte referentiel_version_id) ; `code` n'est qu'un libelle. */
export async function lireReferentielObservation(userId: string, critere: { code?: string; versionId?: string } = {}): Promise<Referentiel> {
  return withAuthenticatedContext(userId, async (client) => {
    const { rows } = await client.query<{ d: Referentiel }>("SELECT get_observation_referentiel($1::text, $2::uuid) AS d", [critere.code ?? null, critere.versionId ?? null]);
    return rows[0].d;
  });
}

export interface AffectationObservable {
  teacherId: string;
  classId: string;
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
      `SELECT t.id AS "teacherId", c.id AS "classId", t.nom || ' ' || t.prenom || ' (' || t.matricule || ')' AS enseignant, t.matricule, a.discipline,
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

// ------------------------------------------------------------------------------------------------ observations persistees
export type ModeSaisie = "direct" | "differe";
export type Statut = "brouillon" | "valide";

export interface ObservationLigne {
  id: string;
  evaluateur_id: string;
  unit_id: string;
  class_id: string;
  teacher_id: string;
  discipline: string;
  mode: ModeSaisie;
  statut: Statut;
  referentiel_version_id: string;
  revision: number;
  date_seance: string | null;
  horaire: string | null;
  duree_prevue_s: number | null;
  objet: string | null;
  effectif_present: number | null;
  duree_seance_s: number | null;
  temps_actif_s: number | null;
  temps_mort_s: number | null;
  engages_1: number | null;
  engages_2: number | null;
  engages_3: number | null;
  reussites_sortie: number | null;
  mesures: Record<string, unknown>;
  notes: { id: number; ts: number; texte: string; indicateur: string }[];
  positionnement: Record<string, unknown>;
  faits: Record<string, string>;
  resultat: Record<string, unknown> | null;
  saisie_le: string;
  maj_le: string;
  valide_le: string | null;
  valide_par: string | null;
  delai_positionnement_h: string | null;
  hors_delai: boolean | null;
  reouverture_demandee: boolean;
}

/** Libelle lisible de la classe/enseignant, joint aux vues du perimetre (jamais aux tables). */
export interface ObservationResume extends ObservationLigne {
  enseignant: string | null;
  classe: string | null;
}

export type CauseErreur = "conflit" | "etat" | "refuse" | "invalide" | "introuvable" | "autre";
export class ErreurObservation extends Error {
  constructor(public cause: CauseErreur, message: string, public codePg?: string, public details: string[] = []) {
    super(message);
  }
}

/**
 * EV001 : revision perimee (code PROPRE a l'application) ; 55006 : etat interdit ; 42501 : refus ; 22023 / 22P02 / 23514 / 23502 (champ obligatoire vide) : donnee
 * invalide. 40001 n'est PAS traduit : c'est l'echec de serialisation de PostgreSQL, qui releve d'un rejeu, pas d'un « recharger ».
 */
export function traduireErreurPg(e: unknown): never {
  const x = e as { code?: string; message?: string };
  const m = x.message ?? "erreur";
  switch (x.code) {
    case "EV001": throw new ErreurObservation("conflit", m, x.code);
    case "55006": throw new ErreurObservation("etat", m, x.code);
    case "42501": throw new ErreurObservation("refuse", m, x.code);
    case "22023": case "22P02": case "23514": case "23502": throw new ErreurObservation("invalide", m, x.code);
    default: throw e;
  }
}
const appeler = async <T>(userId: string, sql: string, params: unknown[]): Promise<T> => {
  try {
    return await withAuthenticatedContext(userId, async (client) => (await client.query<{ r: T }>(sql, params)).rows[0].r);
  } catch (e) {
    return traduireErreurPg(e);
  }
};

export const creerObservation = (userId: string, o: { id: string; classId: string; teacherId: string; discipline: string; mode: ModeSaisie; dateSeance: string; horaire: string }) =>
  appeler<{ id: string; revision: number; statut: Statut; mode: ModeSaisie }>(userId, "SELECT create_observation($1, $2, $3, $4, $5, $6, $7) AS r", [o.id, o.classId, o.teacherId, o.discipline, o.mode, o.dateSeance, o.horaire]);

/** `patch` : uniquement des cles de la liste blanche de la base (une cle inconnue est REFUSEE, jamais ignoree). */
export const enregistrerObservation = (userId: string, id: string, revisionDeBase: number, patch: Record<string, unknown>) =>
  appeler<{ id: string; revision: number; maj_le: string }>(userId, "SELECT save_observation($1, $2, $3::jsonb) AS r", [id, revisionDeBase, JSON.stringify(patch)]);

/** `resultat` : instantane CALCULE PAR LE SERVEUR (jamais fourni par le navigateur). */
export const soumettreObservation = (userId: string, id: string, revisionDeBase: number, resultat: unknown) =>
  appeler<{ id: string; statut: Statut; hors_delai: boolean; delai_positionnement_h: string; revision: number }>(userId, "SELECT submit_observation($1, $2, $3::jsonb) AS r", [id, revisionDeBase, JSON.stringify(resultat)]);

export const demanderReouverture = (userId: string, id: string, motif: string) =>
  appeler<{ id: string; demande: boolean }>(userId, "SELECT request_observation_reopening($1, $2) AS r", [id, motif]);

export const deciderReouverture = (userId: string, id: string, autorise: boolean, commentaire: string | null) =>
  appeler<{ id: string; statut: Statut; autorise: boolean; revision?: number }>(userId, "SELECT decide_observation_reopening($1, $2, $3) AS r", [id, autorise, commentaire]);

/** Observations visibles de l'appelant (auteur, ou habilitation + perimetre : la vue l'applique). */
/**
 * Les colonnes timestamptz et date arrivent du pilote pg sous forme d'objets Date alors que leur type declare est une chaine
 * (meme defaut que date_seance, corrige en SQL) : on les NORMALISE ici, a la frontiere, en ISO 8601. Aucun Date ne traverse la couche d'acces.
 */
const INSTANTS = ["saisie_le", "maj_le", "valide_le"] as const;
function normaliser<T extends object>(ligne: T): T {
  const r = ligne as Record<string, unknown>;
  for (const k of INSTANTS) if (r[k] instanceof Date) r[k] = (r[k] as Date).toISOString();
  return ligne;
}

export async function listerObservations(userId: string): Promise<ObservationResume[]> {
  return withAuthenticatedContext(userId, async (client) => {
    const { rows } = await client.query<ObservationResume>(
      `SELECT o.*, to_char(o.date_seance, 'YYYY-MM-DD') AS date_seance, t.nom || ' ' || t.prenom || ' (' || t.matricule || ')' AS enseignant, c.name AS classe
         FROM v_observations o
         LEFT JOIN v_teachers t ON t.id = o.teacher_id
         LEFT JOIN v_classes c ON c.id = o.class_id
        ORDER BY o.maj_le DESC LIMIT 500`
    );
    return rows.map(normaliser);
  });
}

export async function lireObservation(userId: string, id: string): Promise<ObservationResume | null> {
  return withAuthenticatedContext(userId, async (client) => {
    const { rows } = await client.query<ObservationResume>(
      `SELECT o.*, to_char(o.date_seance, 'YYYY-MM-DD') AS date_seance, t.nom || ' ' || t.prenom || ' (' || t.matricule || ')' AS enseignant, c.name AS classe
         FROM v_observations o
         LEFT JOIN v_teachers t ON t.id = o.teacher_id
         LEFT JOIN v_classes c ON c.id = o.class_id
        WHERE o.id = $1`,
      [id]
    );
    return rows[0] ? normaliser(rows[0]) : null;
  });
}

export async function lireMesRoles(userId: string): Promise<string[]> {
  return withAuthenticatedContext(userId, async (client) => (await client.query<{ role: string }>("SELECT role FROM v_my_roles")).rows.map((r) => r.role));
}
