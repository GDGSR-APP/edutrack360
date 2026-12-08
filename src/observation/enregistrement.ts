import { ErreurObservation, enregistrerObservation } from "../data-access/observation";

/*
 * ENREGISTREMENT d'un brouillon : point d'entree de l'action `?/enregistrer` (enregistrement continu de l'ecran de saisie).
 *
 * Le formulaire apporte l'identifiant, la revision que l'evaluateur croit modifier, et un patch JSON. Le patch ne passe que s'il
 * ne contient QUE des champs de saisie : la date et l'heure de la seance en sont exclues (base de la mesure de conformite des 48 h,
 * leur modification est une decision a part), de meme que tout champ que la base n'accepte pas (qui, lui, est aussi refuse par la
 * liste blanche de save_observation). Les valeurs invalides (negatifs, effectif < 1...) sont refusees par la base (23514).
 * Une revision perimee est un CONFLIT (EV001) : jamais de nouvel essai avec une revision rafraichie, qui ecraserait l'autre onglet.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CHAMPS_ENREGISTRABLES: ReadonlySet<string> = new Set([
  "duree_prevue_s", "objet", "effectif_present", "duree_seance_s", "temps_actif_s", "temps_mort_s",
  "engages_1", "engages_2", "engages_3", "reussites_sortie", "mesures", "notes", "positionnement", "faits",
]);

export async function traiterEnregistrement(userId: string, form: FormData) {
  const id = String(form.get("id") ?? "");
  const revision = Number(form.get("revision"));
  if (!UUID.test(id) || !Number.isInteger(revision) || revision < 1) throw new ErreurObservation("invalide", "identifiant ou revision invalide");
  let patch: unknown;
  try {
    patch = JSON.parse(String(form.get("patch") ?? ""));
  } catch {
    throw new ErreurObservation("invalide", "modification illisible");
  }
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) throw new ErreurObservation("invalide", "modification invalide");
  const inconnus = Object.keys(patch).filter((k) => !CHAMPS_ENREGISTRABLES.has(k));
  if (inconnus.length) throw new ErreurObservation("invalide", `champ non modifiable depuis l'écran de saisie : ${inconnus.join(", ")}`);
  return enregistrerObservation(userId, id, revision, patch as Record<string, unknown>);
}
