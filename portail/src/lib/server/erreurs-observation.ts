import { error, fail } from "@sveltejs/kit";
import { ErreurObservation } from "#src/data-access/observation.ts";

/*
 * Traduction des causes typees de la couche d'acces en reponses HTTP. L'ecran n'analyse jamais un texte d'erreur :
 *   conflit  -> 409, « recharger » (revision perimee, code EV001 de la base ; un echec de serialisation 40001 n'arrive pas ici)
 *   etat     -> 409, fiche validee : lecture seule
 *   invalide -> 422, avec la liste des motifs
 *   refuse   -> 403 ; introuvable -> 404 (une fiche hors visibilite est indiscernable d'une fiche inexistante)
 */
export function reponseErreur(e: unknown) {
  if (!(e instanceof ErreurObservation)) throw e;
  switch (e.cause) {
    case "conflit":
      return fail(409, { cause: e.cause, message: "La fiche a changé depuis votre dernière lecture : rechargez-la.", details: [] as string[] });
    case "etat":
      return fail(409, { cause: e.cause, message: "Cette fiche est validée : elle est en lecture seule.", details: [] as string[] });
    case "invalide":
      return fail(422, { cause: e.cause, message: e.message, details: e.details });
    case "refuse":
      return error(403, "Accès refusé.");
    case "introuvable":
      return error(404, "Observation introuvable.");
    default:
      throw e;
  }
}
