import { secondesDepuisMs } from "./fiche";

/*
 * Chronometres du mode DIRECT : fonctions pures (l'horloge `maintenant` est toujours passee en argument), pour que chaque regle
 * soit testee sans interface.
 *
 *  - le temps ecoule est calcule par DELTA d'horloge (acc + maintenant - depuis), jamais en comptant des « ticks » : un onglet en
 *    arriere-plan, une tablette en veille ou un rechargement ne font pas deriver le chronometre ; une horloge reculee ne rend
 *    jamais un temps negatif ;
 *  - temps actif et temps mort sont MUTUELLEMENT EXCLUSIFS (un meme instant ne peut pas etre les deux) ; ni l'un ni l'autre ne court
 *    quand la seance est en pause ;
 *  - « absent n'est pas 0 » : un chronometre jamais demarre n'ecrit rien (null) ; « aucun temps mort » est une reponse explicite
 *    (fixer(…, 0)), pas un chronometre que l'on a simplement oublie ;
 *  - les rappels d'engagement tombent a 10 %, 50 % et 90 % de la duree PREVUE de la seance (RAPPELS) ; le declenchement manuel
 *    couvre le cas d'une duree prevue absente.
 */

export interface Chrono {
  /** millisecondes accumulees avant le dernier demarrage */
  acc: number;
  /** instant (ms epoch) du dernier demarrage, null si arrete */
  depuis: number | null;
  /** a ete demarre ou fixe au moins une fois : sinon la mesure reste NON RENSEIGNEE */
  touche: boolean;
}
export interface Chronos {
  seance: Chrono;
  actif: Chrono;
  mort: Chrono;
}
export type NomChrono = keyof Chronos;

export const chronoVide = (): Chrono => ({ acc: 0, depuis: null, touche: false });
export const chronosVides = (): Chronos => ({ seance: chronoVide(), actif: chronoVide(), mort: chronoVide() });

/** Rappels d'engagement : fractions de la duree prevue (debut, milieu, fin de seance). */
export const RAPPELS: readonly [number, number, number] = [0.1, 0.5, 0.9];

export const enMarche = (c: Chrono): boolean => c.depuis !== null;

export function ecoule(c: Chrono, maintenant: number): number {
  return c.acc + (c.depuis !== null ? Math.max(0, maintenant - c.depuis) : 0);
}

function arreter(c: Chrono, maintenant: number): Chrono {
  return c.depuis === null ? c : { acc: ecoule(c, maintenant), depuis: null, touche: true };
}
const demarrer = (c: Chrono, maintenant: number): Chrono => (c.depuis !== null ? c : { acc: c.acc, depuis: maintenant, touche: true });

/** Demarre la seance si elle est arretee, la met en pause sinon. Mettre la seance en pause arrete aussi temps actif et temps mort. */
export function basculerSeance(ch: Chronos, maintenant: number): Chronos {
  if (enMarche(ch.seance)) {
    return { seance: arreter(ch.seance, maintenant), actif: arreter(ch.actif, maintenant), mort: arreter(ch.mort, maintenant) };
  }
  return { ...ch, seance: demarrer(ch.seance, maintenant) };
}

/**
 * Demarre / arrete temps actif ou temps mort. Demarrer l'un arrete l'autre au MEME instant (exclusion mutuelle). Refuse (inchange)
 * tant que la seance n'est pas en marche : on ne mesure pas un temps d'apprentissage hors seance.
 */
export function basculerPartie(ch: Chronos, nom: "actif" | "mort", maintenant: number): Chronos {
  const autre = nom === "actif" ? "mort" : "actif";
  if (enMarche(ch[nom])) return { ...ch, [nom]: arreter(ch[nom], maintenant) };
  if (!enMarche(ch.seance)) return ch;
  return { ...ch, [nom]: demarrer(ch[nom], maintenant), [autre]: arreter(ch[autre], maintenant) };
}

/** Arrete tout (fin de seance, validation, depart de la page). */
export const toutArreter = (ch: Chronos, maintenant: number): Chronos => ({ seance: arreter(ch.seance, maintenant), actif: arreter(ch.actif, maintenant), mort: arreter(ch.mort, maintenant) });

/** Fixe un chronometre ARRETE a une duree donnee (correction manuelle, ou « aucun temps mort » = 0). Refuse s'il court. */
export function fixer(ch: Chronos, nom: NomChrono, secondes: number | null): Chronos {
  if (enMarche(ch[nom])) return ch;
  if (secondes === null) return { ...ch, [nom]: chronoVide() };
  return { ...ch, [nom]: { acc: Math.max(0, Math.floor(secondes)) * 1000, depuis: null, touche: true } };
}

/** Secondes canoniques d'un chronometre : null s'il n'a jamais ete touche (absent n'est pas 0). */
export function secondes(c: Chrono, maintenant: number): number | null {
  return c.touche ? secondesDepuisMs(ecoule(c, maintenant)) : null;
}

/**
 * Prochain rappel d'engagement a faire : le premier releve dont le seuil est passe ET qui n'est pas encore saisi. null si la seance
 * ne court pas, si la duree prevue est absente (declenchement manuel), ou si tous les releves echus sont faits.
 */
export function rappelDu(ch: Chronos, dureePrevueS: number | null, engages: (number | null)[], maintenant: number): number | null {
  if (!enMarche(ch.seance) || dureePrevueS === null || dureePrevueS <= 0) return null;
  const ecouleS = ecoule(ch.seance, maintenant) / 1000;
  for (let i = 0; i < RAPPELS.length; i++) {
    if (engages[i] === null && ecouleS >= dureePrevueS * RAPPELS[i]) return i;
  }
  return null;
}

/** Premier releve encore vide (declenchement manuel) ; null si les trois sont faits. */
export const prochainReleveVide = (engages: (number | null)[]): number | null => {
  const i = engages.findIndex((v) => v === null);
  return i === -1 ? null : i;
};

// ------------------------------------------------------------------------------------------------ persistance locale

const estChrono = (c: unknown): c is Chrono => {
  const x = c as Chrono;
  return !!x && typeof x === "object" && Number.isFinite(x.acc) && x.acc >= 0 && (x.depuis === null || Number.isFinite(x.depuis)) && typeof x.touche === "boolean";
};

/** Relit des chronometres sauvegardes localement ; toute forme inattendue = null (on repart de zero, jamais d'exception). */
export function chronosDepuisJson(brut: string | null): Chronos | null {
  if (!brut) return null;
  try {
    const j = JSON.parse(brut) as Partial<Chronos>;
    return estChrono(j.seance) && estChrono(j.actif) && estChrono(j.mort) ? { seance: j.seance, actif: j.actif, mort: j.mort } : null;
  } catch {
    return null;
  }
}
