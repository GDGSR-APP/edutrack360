import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { lireAffectationsObservables, lireReferentielObservation } from "#src/data-access/observation.ts";
import { OBSERVATIONS_DEMO } from "#src/dev/observations-demo.ts";

/*
 * Saisie d'observation (v0). Lecture seule : le referentiel (descripteurs, poids, classes) vient de la BASE, les affectations
 * des vues du perimetre. Rien n'est enregistre cote serveur : le brouillon reste dans la tablette (localStorage).
 * Les cas de demonstration (fictifs) ne sont proposes qu'en developpement.
 */
export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.userId) redirect(303, "/");
  const [referentiel, affectations] = await Promise.all([lireReferentielObservation(locals.userId), lireAffectationsObservables(locals.userId)]);
  return { referentiel, affectations, demos: import.meta.env.DEV ? OBSERVATIONS_DEMO : [] };
};
