/*
 * Enregistrement continu d'une fiche : MACHINE A ETATS pure (aucun reseau, aucune horloge), pour que chaque regle soit testee.
 *
 *   inactif -> modifie -> enregistrement -> enregistre
 *                  ^            |  \-> erreur (reessayable)
 *                  |            |  \-> conflit (EV001 : ARRET, jamais de nouvel essai avec une revision rafraichie, qui ecraserait
 *                  |            |       l'autre onglet)  \-> lecture_seule (55006 : la fiche a ete validee)
 *                  +------------+ une modification faite PENDANT l'enregistrement laisse l'etat « modifie » une fois celui-ci fini
 *
 * Issue #15 : deux causes d'ARRET de la reponse du serveur, distinctes d'une coupure reseau (qui reste « erreur », sans plafond) :
 *   - « session » (redirection vers l'accueil : session expiree) -> « session_expiree » : arret immediat, rien ne sert de reessayer ;
 *   - « serveur » (reponse illisible : 502, page HTML, reponse inattendue) -> « erreur » (nouvel essai) pendant ESSAIS_SERVEUR_MAX essais
 *     de suite, puis « serveur_indisponible » : arret.
 *   Ces deux etats d'arret ne sont PAS terminaux : une nouvelle modification ou l'evenement « reprise » (bouton « Réessayer ») relance une
 *   serie neuve d'essais. Un succes remet le compteur a zero.
 *
 * - une seule requete a la fois ; la revision rendue par chaque enregistrement devient la base du suivant ;
 * - « Enregistre a hh h mm » n'apparait qu'APRES confirmation du serveur, avec son horodatage (maj_le), jamais l'horloge locale ;
 * - un echec laisse la fiche « sale » : rien n'a ete enregistre, et la copie locale (filet) doit rester.
 */
import { formaterHeureMaroc } from "./libelles";

export type EtatAutosave = "inactif" | "modifie" | "enregistrement" | "enregistre" | "erreur" | "conflit" | "lecture_seule" | "session_expiree" | "serveur_indisponible";

/** Nombre d'echecs « serveur » de suite apres lesquels les nouveaux essais automatiques s'arretent (issue #15). */
export const ESSAIS_SERVEUR_MAX = 3;

export interface Autosave {
  etat: EtatAutosave;
  /** revision serveur connue : base du prochain enregistrement */
  revision: number;
  /** une requete est partie et n'a pas repondu */
  enCours: boolean;
  /** des modifications ne sont pas (ou pas encore confirmees) enregistrees */
  sale: boolean;
  /** horodatage ISO rendu par le serveur au dernier enregistrement confirme */
  enregistreLe: string | null;
  message: string | null;
  /** echecs « serveur » (reponse illisible) de suite ; remis a zero par un succes, une modification ou une reprise */
  echecsServeur: number;
}

export type Evenement =
  | { type: "modification" }
  | { type: "envoi" }
  | { type: "succes"; revision: number; majLe: string }
  | { type: "echec"; cause: "conflit" | "etat" | "autre" | "session" | "serveur"; message?: string }
  /** « Réessayer » : relance une serie d'essais depuis l'un des deux etats d'arret (sans effet ailleurs) */
  | { type: "reprise" };

export const demarrer = (revision: number, valide = false): Autosave => ({
  etat: valide ? "lecture_seule" : "inactif", revision, enCours: false, sale: false, enregistreLe: null, message: null, echecsServeur: 0,
});

/** Peut-on lancer un enregistrement maintenant ? (une seule requete a la fois, jamais apres un conflit ni sur une fiche validee) */
export const peutEnvoyer = (s: Autosave): boolean => !s.enCours && s.sale && (s.etat === "modifie" || s.etat === "erreur");

export function transition(s: Autosave, e: Evenement): Autosave {
  if (s.etat === "conflit" || s.etat === "lecture_seule") {
    // etats terminaux : une reponse tardive ne les rouvre pas, une modification n'est plus enregistree
    return e.type === "echec" || e.type === "succes" ? { ...s, enCours: false } : s;
  }
  switch (e.type) {
    case "modification":
      return { ...s, sale: true, etat: s.enCours ? "enregistrement" : "modifie", message: null, echecsServeur: 0 };
    case "envoi":
      if (!peutEnvoyer(s)) return s;
      // l'instantane part : toute modification ulterieure remettra « sale » a vrai
      return { ...s, enCours: true, sale: false, etat: "enregistrement" };
    case "succes":
      return { ...s, enCours: false, revision: e.revision, enregistreLe: e.majLe, etat: s.sale ? "modifie" : "enregistre", message: null, echecsServeur: 0 };
    case "echec":
      if (e.cause === "conflit") return { ...s, enCours: false, sale: true, etat: "conflit", message: e.message ?? null };
      if (e.cause === "etat") return { ...s, enCours: false, sale: true, etat: "lecture_seule", message: e.message ?? null };
      if (e.cause === "session") return { ...s, enCours: false, sale: true, etat: "session_expiree", message: e.message ?? null };
      if (e.cause === "serveur") {
        const echecsServeur = s.echecsServeur + 1;
        return { ...s, enCours: false, sale: true, etat: echecsServeur >= ESSAIS_SERVEUR_MAX ? "serveur_indisponible" : "erreur", message: e.message ?? null, echecsServeur };
      }
      return { ...s, enCours: false, sale: true, etat: "erreur", message: e.message ?? null };
    case "reprise":
      return s.etat === "session_expiree" || s.etat === "serveur_indisponible" ? { ...s, etat: "modifie", message: null, echecsServeur: 0 } : s;
  }
}

/** Texte d'etat affiche a l'evaluateur. */
export function libelleAutosave(s: Autosave): string {
  switch (s.etat) {
    case "inactif": return s.enregistreLe ? `Enregistré à ${formaterHeureMaroc(s.enregistreLe)}` : "Aucune modification";
    case "modifie": return "Non enregistré";
    case "enregistrement": return "Enregistrement…";
    case "enregistre": return `Enregistré à ${formaterHeureMaroc(s.enregistreLe) ?? "?"}`;
    case "erreur": return "Non enregistré : nouvel essai en cours";
    case "conflit": return "Non enregistré : la fiche a été modifiée ailleurs";
    case "lecture_seule": return "Fiche validée : lecture seule";
    // TEXTES PROVISOIRES : le choix des mots revient au directeur de projet (issue #15)
    case "session_expiree": return "Non enregistré : session expirée";
    case "serveur_indisponible": return "Non enregistré : serveur indisponible";
  }
}
