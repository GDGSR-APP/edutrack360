import { ErreurObservation, lireObservation, lireReferentielObservation, soumettreObservation } from "../data-access/observation";
import { evaluerFiche, verifier, type FaitsObserves, type Positionnement } from "./calcul";
import { expliquerRefus } from "./libelles";
import { verifierMesures, type MesuresFiche } from "./mesures";

/*
 * SOUMISSION d'une observation : point d'entree UNIQUE pour valider une fiche, appele par l'action SvelteKit.
 *
 * Garantie : le resultat enregistre (score, classe, detail) est CALCULE ICI, par le serveur, a partir de l'etat de la fiche EN
 * BASE et du referentiel de SA version (lu par identifiant). Le formulaire n'apporte que deux choses : l'identifiant de la fiche et
 * la revision que l'utilisateur croit valider. Tout autre champ poste (resultat, score, classe...) est IGNORE, jamais lu.
 * La fonction SQL submit_observation fait confiance a son appelant (app_role) pour cet instantane : cette garantie est donc ICI,
 * et le test tests/observation/soumission.test.js la verrouille. Aucun autre fichier ne doit appeler soumettreObservation.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function traiterSoumission(userId: string, form: FormData) {
  const id = String(form.get("id") ?? "");
  const revision = Number(form.get("revision"));
  if (!UUID.test(id) || !Number.isInteger(revision) || revision < 1) throw new ErreurObservation("invalide", "identifiant ou revision invalide");

  const o = await lireObservation(userId, id);
  if (!o) throw new ErreurObservation("introuvable", "observation introuvable");
  if (o.revision !== revision) throw new ErreurObservation("conflit", `la fiche a change (revision ${o.revision})`, "EV001");

  const ref = await lireReferentielObservation(userId, { versionId: o.referentiel_version_id });
  const mesures: MesuresFiche = {
    effectif_present: o.effectif_present,
    duree_seance_s: o.duree_seance_s,
    temps_actif_s: o.temps_actif_s,
    temps_mort_s: o.temps_mort_s,
    engages: [o.engages_1, o.engages_2, o.engages_3],
    reussites_sortie: o.reussites_sortie,
    mesures: o.mesures,
  };
  const positionnement = o.positionnement as Positionnement;
  const faits = o.faits as FaitsObserves;
  const erreursMesures = verifierMesures(ref, mesures, { soumission: true });
  const erreursIndicateurs = verifier(ref, positionnement, faits).map((e) => ({ code: e.code, message: e.message }));
  if (erreursMesures.length || erreursIndicateurs.length) {
    const vide =
      Object.values({ ...mesures, engages: undefined }).every((v) => v === null || v === undefined || (typeof v === "object" && Object.keys(v).length === 0)) &&
      mesures.engages.every((v) => v === null) && Object.keys(positionnement).length === 0 && Object.keys(faits).length === 0;
    const { message, details } = expliquerRefus(ref, erreursMesures, erreursIndicateurs, vide);
    throw new ErreurObservation("invalide", message, undefined, details);
  }

  // calcule sur la revision lue, soumis avec cette meme revision : la base refuse (EV001) si la fiche a bouge entre-temps
  return soumettreObservation(userId, id, o.revision, evaluerFiche(ref, positionnement, faits));
}
