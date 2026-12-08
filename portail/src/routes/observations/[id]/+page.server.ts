import { error, fail, redirect } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import { deciderReouverture, demanderReouverture, lireMesRoles, lireObservation, lireReferentielObservation } from "#src/data-access/observation.ts";
import { traiterSoumission } from "#src/observation/soumission.ts";
import { traiterEnregistrement } from "#src/observation/enregistrement.ts";
import { reponseErreur } from "#lib/server/erreurs-observation.ts";

/*
 * Fiche d'observation. LECTURE par la vue (auteur ; direction pedagogique / cellule centrale dans leur perimetre ; sinon 404, sans
 * distinguer « inexistante » de « invisible »). La SOUMISSION passe EXCLUSIVEMENT par traiterSoumission : le formulaire n'apporte
 * que l'identifiant et la revision, le resultat est calcule par le serveur (tests/observation/soumission.test.js).
 * Reouverture : demande par l'auteur avec un motif ; decision par un AUTRE utilisateur habilite (la base refuse l'auteur).
 */
export const load: PageServerLoad = async ({ locals, params }) => {
  if (!locals.userId) redirect(303, "/");
  const [o, roles] = await Promise.all([lireObservation(locals.userId, params.id), lireMesRoles(locals.userId)]);
  if (!o) error(404, "Observation introuvable.");
  const mienne = o.evaluateur_id === locals.userId;
  // le referentiel de la VERSION DE LA FICHE (par identifiant), jamais « le plus recent » : une fiche garde les regles sous lesquelles elle a ete ouverte
  const referentiel = await lireReferentielObservation(locals.userId, { versionId: o.referentiel_version_id });
  return {
    o,
    referentiel,
    userId: locals.userId,
    mienne,
    peutDecider: !mienne && o.statut === "valide" && o.reouverture_demandee && roles.some((r) => r === "direction_pedagogique" || r === "cellule_centrale"),
  };
};

export const actions: Actions = {
  // enregistrement continu : appelee par fetch (pas de rechargement de la page : l'etat de saisie ne doit pas etre ecrase)
  enregistrer: async ({ locals, request }) => {
    if (!locals.userId) redirect(303, "/");
    try {
      const r = await traiterEnregistrement(locals.userId, await request.formData());
      return { enregistre: { revision: r.revision, maj_le: r.maj_le } };
    } catch (e) {
      return reponseErreur(e);
    }
  },
  soumettre: async ({ locals, request }) => {
    if (!locals.userId) redirect(303, "/");
    try {
      await traiterSoumission(locals.userId, await request.formData());
    } catch (e) {
      return reponseErreur(e);
    }
    return { ok: "Fiche validée." };
  },
  demander: async ({ locals, params, request }) => {
    if (!locals.userId) redirect(303, "/");
    const motif = String((await request.formData()).get("motif") ?? "").trim();
    if (motif.length < 5) return fail(400, { cause: "invalide", message: "Indiquez le motif de la réouverture.", details: [] as string[] });
    try {
      await demanderReouverture(locals.userId, params.id, motif);
    } catch (e) {
      return reponseErreur(e);
    }
    return { ok: "Demande de réouverture enregistrée." };
  },
  decider: async ({ locals, params, request }) => {
    if (!locals.userId) redirect(303, "/");
    const f = await request.formData();
    const decision = f.get("decision");
    if (decision !== "autoriser" && decision !== "refuser") return fail(400, { cause: "invalide", message: "Décision inconnue.", details: [] as string[] });
    const commentaire = String(f.get("commentaire") ?? "").trim() || null;
    try {
      await deciderReouverture(locals.userId, params.id, decision === "autoriser", commentaire);
    } catch (e) {
      return reponseErreur(e);
    }
    return { ok: decision === "autoriser" ? "Réouverture autorisée." : "Réouverture refusée." };
  },
};
