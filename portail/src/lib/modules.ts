/*
 * Registre des modules de l'accueil (ADR 0008). Fichier SERVEUR par usage : seul `routes/+page.server.ts` l'appelle, et seuls les modules
 * VISIBLES de l'utilisateur sont renvoyes a la page. Un profil sans droit ne recoit pas le module : ni dans le HTML, ni dans les donnees de la page
 * (jamais de masquage par CSS ou par `hidden`).
 */

export type IdModule = "evaluations" | "absences" | "notes" | "audit";
export type EtatModule = "disponible" | "en_preparation";

export interface Module {
  id: IdModule;
  titre: string;
  description: string;
  etat: EtatModule;
  /** Adresse du module ; null tant qu'il est « en preparation » (la carte n'est alors PAS un lien). */
  href: "/observations" | null;
}

export const MODULES: readonly Module[] = [
  {
    id: "evaluations",
    titre: "Évaluations des enseignants",
    description: "Observer des séances de classe, saisir et valider les fiches d'observation.",
    etat: "disponible",
    href: "/observations",
  },
  {
    id: "absences",
    titre: "Absences et discipline",
    description: "Suivi des absences et de la discipline, à partir des fichiers importés de Koolskools.",
    etat: "en_preparation",
    href: null,
  },
  {
    id: "notes",
    titre: "Notes et performance",
    description: "Notes et performance : tout résultat calculé est marqué PROVISOIRE jusqu'à validation humaine.",
    etat: "en_preparation",
    href: null,
  },
  {
    id: "audit",
    titre: "Audit institutionnel",
    description: "Vue d'audit à l'échelle du réseau.",
    etat: "en_preparation",
    href: null,
  },
];

/** Valeur spéciale : tout compte connecté (c'est ce que fait aujourd'hui le garde de /observations). */
export const TOUTE_SESSION = "*";

/**
 * PROVISOIRE : matrice des rôles non signée.
 *
 * Source UNIQUE de la visibilité des modules par rôle ; à remplacer par la matrice signée. Rien d'autre dans le code ne décide qui voit quoi.
 *  - evaluations : le garde de /observations (routes/observations/+page.server.ts) n'exige qu'une SESSION, aucun rôle (les droits sont dans la
 *    base : la vue v_observations et create_observation). On reprend donc exactement cela : tout compte connecté. Attention : la migration 21
 *    note que `admin_fonctionnel_central` n'a AUCUN accès aux fiches par ce seul rôle (arbitrage en attente) : il voit le module et une liste vide.
 *  - absences, notes, audit : `admin_fonctionnel_central` seulement, en carte « En préparation » non cliquable.
 */
export const VISIBILITE: Record<IdModule, typeof TOUTE_SESSION | readonly string[]> = {
  evaluations: TOUTE_SESSION,
  absences: ["admin_fonctionnel_central"],
  notes: ["admin_fonctionnel_central"],
  audit: ["admin_fonctionnel_central"],
};

/** Modules que ces rôles ont le droit de voir, dans l'ordre du registre. */
export function modulesVisibles(roles: readonly string[]): Module[] {
  return MODULES.filter((m) => {
    const v = VISIBILITE[m.id];
    return v === TOUTE_SESSION || v.some((r) => roles.includes(r));
  }).map((m) => ({ ...m }));
}
