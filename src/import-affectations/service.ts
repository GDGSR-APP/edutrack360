/*
 * Service de l'ecran /admin/import (le portail n'en est que l'enveloppe HTTP). Deux familles de resultats VOLONTAIREMENT
 * distinctes, car elles appellent deux actions differentes du directeur de projet (decision du 04/12/2026) :
 *
 *   - REFUS DE FICHIER  (type "refus_fichier") : le fichier lui-meme est inutilisable (pas un classeur, onglet ou
 *     en-tete renomme, numerotation absente, trop gros...). AUCUNE ligne n'a ete examinee. Action : renvoyer le
 *     canevas d'origine, correctement enregistre.
 *   - QUARANTAINE DE LIGNE (type "rapport", liste `quarantaine`) : le fichier est lisible, certaines lignes sont a
 *     corriger (numero de ligne Excel + motif). Action : corriger ces lignes et relancer. Rien n'est importe tant
 *     qu'il en reste une (tout ou rien).
 *
 * Le rapport ne reproduit AUCUN nom : ni dans les motifs (la base n'en rend pas), ni dans le nom du fichier (non rendu).
 * L'application n'est proposee que si le rapport est applicable ; le jeton d'application est a usage unique, lie a
 * l'utilisateur, garde en MEMOIRE du processus : INSTANCE UNIQUE imposee au demarrage (instance-unique.ts) ; la reponse durable est un
 * stockage en base (docs/architecture/deploiement-portail.md, section 1).
 */
import { createHash, randomBytes } from "node:crypto";
import { apercuAffectations, appliquerAffectations, type LigneAnalyse, type RapportBase } from "../data-access/imports";
import { analyserClasseur, type LigneImport } from "./analyseur";
import { FichierRejete, type OptionsLecture } from "./lecteur";

export const CODE_REFUS_VERS_CONSIGNE: Record<string, { titre: string; consigne: string }> = {
  aucun_fichier: { titre: "Aucun fichier reçu", consigne: "Choisir le canevas d'affectations (.xlsx) puis relancer." },
  mauvaise_extension: { titre: "Ce n'est pas un classeur .xlsx", consigne: "Enregistrer le canevas au format Excel (.xlsx) puis le renvoyer." },
  archive_refusee: {
    titre: "Fichier illisible ou hors limites",
    consigne: "Le fichier n'est pas un classeur Excel valide, ou il est trop volumineux. Renvoyer le canevas d'origine, enregistré depuis Excel au format .xlsx.",
  },
  xlsx_invalide: { titre: "Classeur illisible", consigne: "Rouvrir le canevas dans Excel, l'enregistrer au format .xlsx, puis le renvoyer." },
  onglet_absent: { titre: "Onglet « Affectations » introuvable", consigne: "Ne pas renommer ni supprimer les onglets du canevas. Reprendre le canevas d'origine." },
  entete_introuvable: {
    titre: "En-tête des colonnes introuvable ou modifié",
    consigne: "Ne pas renommer ni déplacer les colonnes du canevas : annee_scolaire … date_fin. Reprendre le canevas d'origine.",
  },
  numerotation_lignes_absente: {
    titre: "Numéros de ligne absents du fichier",
    consigne: "Le fichier a été produit par un outil qui n'écrit pas les numéros de ligne : le rapport indiquerait de fausses lignes. Ouvrir le fichier dans Excel, l'enregistrer en .xlsx, puis le renvoyer.",
  },
  numerotation_cellules_absente: {
    titre: "Positions de cellules absentes du fichier",
    consigne: "Le fichier a été produit par un outil qui n'écrit pas les positions des cellules. Ouvrir le fichier dans Excel, l'enregistrer en .xlsx, puis le renvoyer.",
  },
  trop_de_lignes: { titre: "Trop de lignes", consigne: "Scinder le fichier en plusieurs envois." },
  delai_depasse: { titre: "Fichier trop complexe", consigne: "La lecture a dépassé le délai autorisé. Renvoyer le canevas d'origine ; si cela persiste, scinder le fichier." },
  memoire_depassee: { titre: "Fichier trop complexe", consigne: "La lecture a dépassé la mémoire autorisée. Renvoyer le canevas d'origine ; si cela persiste, scinder le fichier." },
  lecture: { titre: "Lecture impossible", consigne: "Renvoyer le canevas d'origine. Si cela persiste, signaler le problème." },
};

/** Libelles des motifs de quarantaine et des avertissements (le texte detaille vient de la base). */
export const LIBELLE_MOTIF: Record<string, string> = {
  unite_inconnue: "Établissement inconnu ou hors périmètre",
  matricule_vide: "Matricule vide",
  matricule_inconnu: "Matricule absent du référentiel enseignants",
  discipline_non_reconnue: "Discipline non reconnue",
  annee_scolaire_inconnue: "Année scolaire inconnue",
  niveau_non_reconnu: "Niveau non reconnu",
  niveau_incoherent_avec_le_cycle: "Niveau incohérent avec le cycle de l'établissement",
  cycle_unite_non_renseigne: "Cycle de l'établissement non renseigné (administration)",
  niveau_incoherent_avec_la_classe: "Niveau incohérent avec la classe",
  classe_inexistante: "Classe inexistante",
  dates_incoherentes: "Dates incohérentes ou illisibles",
  ligne_incomplete: "Ligne incomplète",
  doublon_dans_le_fichier: "Doublon dans le fichier",
  nom_different_du_referentiel: "Nom différent du référentiel",
  nom_non_renseigne: "Nom ou prénom non renseigné",
  enseignant_desactive: "Enseignant désactivé à la date de début",
};

export interface RefusFichier {
  type: "refus_fichier";
  code: string;
  titre: string;
  consigne: string;
  /** message technique de la garde ou du lecteur (sans donnee du fichier) */
  detail: string;
}
export interface LigneRapport extends LigneAnalyse {
  libelle: string;
}
export interface RapportApercu {
  type: "rapport";
  /** present SEULEMENT si l'import est applicable (aucune quarantaine, au moins une ligne) */
  jeton: string | null;
  fichier: { lignesZone: number; exemplesIgnores: number; datesLuesCommeTexte: number; ligneEntete: number };
  base: { lignes: number; aCreer: number; aMettreAJour: number; inchangees: number; raison: string | null };
  quarantaine: LigneRapport[];
  avertissements: LigneRapport[];
  /** Message pour l'ADMINISTRATEUR quand 100 % des lignes echouent sur la resolution d'unite ; jamais un nom d'unite ni un compte du reseau. */
  signalConfiguration: string | null;
}
export interface ResultatApplication {
  type: "resultat";
  statut: "applique" | "refuse";
  signalConfiguration?: null; // propre a l'apercu ; present ici pour que le gabarit lise le meme champ
  base: RapportApercu["base"];
  quarantaine: LigneRapport[];
  avertissements: LigneRapport[];
}
export interface JetonExpire {
  type: "jeton_expire";
}
export type SortieApercu = RefusFichier | RapportApercu;

const lib = (l: LigneAnalyse): LigneRapport => ({ ...l, libelle: LIBELLE_MOTIF[l.motif] ?? l.motif });
const resume = (r: RapportBase) => ({
  lignes: r.lignes,
  aCreer: r.a_creer,
  aMettreAJour: r.a_mettre_a_jour,
  inchangees: r.inchangees,
  raison: r.raison ?? null,
});

/** Texte du signal : ne dit RIEN du reseau (ni nombre, ni noms d'unites, ni contenu de la table d'alias). */
export const SIGNAL_CONFIGURATION = (n: number) =>
  `Les ${n} lignes du fichier échouent toutes sur la reconnaissance de l'établissement. Si ce canevas est légitime, la cause est probablement un défaut de configuration du portail (correspondances d'établissements non alimentées), et non le fichier : prévenir l'administrateur technique avant de renvoyer quoi que ce soit aux directeurs.`;

export function refusFichier(code: string, detail = ""): RefusFichier {
  const c = CODE_REFUS_VERS_CONSIGNE[code] ?? CODE_REFUS_VERS_CONSIGNE.lecture;
  return { type: "refus_fichier", code, titre: c.titre, consigne: c.consigne, detail };
}

// ------------------------------------------------------------------ jetons d'application
interface Attente {
  userId: string;
  lignes: LigneImport[];
  sha256: string;
  meta: Record<string, unknown>;
  expire: number;
}
const attentes = new Map<string, Attente>();
const DUREE_JETON_MS = 15 * 60_000;
const MAX_ATTENTES = 50;

function purger(maintenant: number): void {
  for (const [k, v] of attentes) if (v.expire <= maintenant) attentes.delete(k);
  while (attentes.size >= MAX_ATTENTES) attentes.delete(attentes.keys().next().value as string);
}

/** Lit le classeur, interroge la base (aucune ecriture) et rend soit un refus de fichier, soit le rapport. */
export async function previsualiser(userId: string, octets: Uint8Array | null, options: OptionsLecture & { maintenant?: number } = {}): Promise<SortieApercu> {
  if (!octets || octets.length === 0) return refusFichier("aucun_fichier");
  let analyse;
  try {
    analyse = await analyserClasseur(octets, options);
  } catch (e) {
    if (e instanceof FichierRejete) return refusFichier(e.code, e.message);
    throw e;
  }
  const rapport = await apercuAffectations(userId, analyse.lignes);
  const applicable = rapport.quarantaine.length === 0 && rapport.lignes > 0;
  let jeton: string | null = null;
  if (applicable) {
    const maintenant = options.maintenant ?? Date.now();
    purger(maintenant);
    jeton = randomBytes(32).toString("base64url");
    attentes.set(jeton, {
      userId,
      lignes: analyse.lignes,
      sha256: createHash("sha256").update(octets).digest("hex"),
      meta: { exemples_ignores: analyse.exemplesIgnores, dates_lues_comme_texte: analyse.datesLuesCommeTexte, taille: octets.length },
      expire: maintenant + DUREE_JETON_MS,
    });
  }
  // La regle 4 rend une table d'alias VIDE indiscernable d'un mauvais fichier (meme message pour « inconnu » et « hors perimetre »).
  // Quand TOUTES les lignes echouent pour ce seul motif, l'administrateur est prevenu que la configuration est probablement en cause.
  const toutesSurUnite = rapport.lignes > 0 && rapport.quarantaine.length === rapport.lignes && rapport.quarantaine.every((q) => q.motif === "unite_inconnue");
  return {
    type: "rapport",
    jeton,
    fichier: { lignesZone: analyse.lignesZone, exemplesIgnores: analyse.exemplesIgnores, datesLuesCommeTexte: analyse.datesLuesCommeTexte, ligneEntete: analyse.ligneEntete },
    base: resume(rapport),
    quarantaine: rapport.quarantaine.map(lib),
    avertissements: rapport.avertissements.map(lib),
    signalConfiguration: toutesSurUnite ? SIGNAL_CONFIGURATION(rapport.lignes) : null,
  };
}

/** Applique l'import apercu. Jeton a usage UNIQUE, valable pour l'utilisateur qui l'a obtenu seulement. */
export async function appliquer(userId: string, jeton: string, maintenant = Date.now()): Promise<ResultatApplication | JetonExpire> {
  const a = attentes.get(jeton);
  if (!a || a.userId !== userId || a.expire <= maintenant) {
    if (a && a.userId === userId) attentes.delete(jeton);
    return { type: "jeton_expire" };
  }
  attentes.delete(jeton);
  const r = await appliquerAffectations(userId, a.lignes, a.sha256, a.meta);
  return {
    type: "resultat",
    statut: r.statut === "applique" ? "applique" : "refuse",
    base: resume(r),
    quarantaine: r.quarantaine.map(lib),
    avertissements: r.avertissements.map(lib),
  };
}

/** Tests uniquement. */
export function _viderAttentes(): void {
  attentes.clear();
}
