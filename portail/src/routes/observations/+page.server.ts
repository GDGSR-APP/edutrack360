import { fail, redirect } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import { creerObservation, enregistrerObservation, ErreurObservation, lireAffectationsObservables, lireMesRoles, listerObservations } from "#src/data-access/observation.ts";
import { reponseErreur } from "#lib/server/erreurs-observation.ts";

/*
 * Liste des observations visibles de l'utilisateur (auteur ; ou direction pedagogique / cellule centrale dans leur perimetre :
 * la VUE l'applique) et creation d'une fiche. Le mode (direct / differe) se choisit a la creation et ne change plus.
 * L'autorisation de creer est dans la base (create_observation : role evaluateur ou direction_pedagogique, classe dans le perimetre) ;
 * le role lu ici ne sert qu'a l'affichage du formulaire.
 */
const ROLES_CREATEURS = ["evaluateur", "direction_pedagogique"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.userId) redirect(303, "/");
  const [observations, roles, affectations] = await Promise.all([listerObservations(locals.userId), lireMesRoles(locals.userId), lireAffectationsObservables(locals.userId)]);
  const peutCreer = roles.some((r) => ROLES_CREATEURS.includes(r));
  return {
    observations: observations.map((o) => ({
      id: o.id, mode: o.mode, statut: o.statut, date_seance: o.date_seance, horaire: o.horaire, enseignant: o.enseignant, classe: o.classe, discipline: o.discipline,
      hors_delai: o.hors_delai, reouverture_demandee: o.reouverture_demandee, mienne: o.evaluateur_id === locals.userId,
    })),
    peutCreer,
    affectations: peutCreer ? affectations.map((a) => ({ cle: `${a.teacherId}|${a.classId}|${a.discipline}`, libelle: `${a.enseignant} · ${a.discipline} · ${a.niveau} · ${a.classe}` })) : [],
    aujourdhui: new Date().toLocaleDateString("sv-SE", { timeZone: "Africa/Casablanca" }),
  };
};

export const actions: Actions = {
  creer: async ({ locals, request }) => {
    if (!locals.userId) redirect(303, "/");
    const f = await request.formData();
    const id = String(f.get("id") ?? "");
    const mode = String(f.get("mode") ?? "");
    const date = String(f.get("date") ?? "");
    const horaire = String(f.get("horaire") ?? "");
    const [teacherId, classId, ...reste] = String(f.get("affectation") ?? "").split("|");
    const discipline = reste.join("|");
    if (!UUID.test(id) || !UUID.test(teacherId ?? "") || !UUID.test(classId ?? "") || !discipline || (mode !== "direct" && mode !== "differe") || !DATE.test(date) || !HEURE.test(horaire)) {
      return fail(400, { cause: "invalide", message: "Choisissez une affectation, un mode, la date et l'heure de début de la séance.", details: [] as string[] });
    }
    // l'affectation doit etre l'une de celles que la base rend visibles a CET utilisateur
    const visibles = await lireAffectationsObservables(locals.userId);
    if (!visibles.some((a) => a.teacherId === teacherId && a.classId === classId && a.discipline === discipline)) {
      return fail(400, { cause: "invalide", message: "Affectation inconnue ou hors de votre périmètre.", details: [] as string[] });
    }
    try {
      const cree = await creerObservation(locals.userId, { id, classId, teacherId, discipline, mode, dateSeance: date });
      // l'heure de DEBUT de la seance est necessaire : le delai de 48 h court depuis le debut de la seance (et non depuis minuit)
      try {
        await enregistrerObservation(locals.userId, id, cree.revision, { horaire });
      } catch (e) {
        // double envoi : la premiere requete a deja enregistre l'heure (revision avancee) ; tout autre echec remonte
        if (!(e instanceof ErreurObservation && e.cause === "conflit")) throw e;
      }
    } catch (e) {
      return reponseErreur(e);
    }
    redirect(303, `/observations/${id}`);
  },
};
