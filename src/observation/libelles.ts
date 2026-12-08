import type { Referentiel } from "./calcul";

/*
 * Libelles LISIBLES des mesures et des indicateurs, pour tout texte destine a un utilisateur (messages de controle, ecrans).
 * Les libelles des indicateurs et des 23 mesures viennent du referentiel publie en base (donnee versionnee) : rien n'est recopie
 * ici. Seuls les champs de contexte qui ne sont pas des mesures du referentiel (effectif, duree totale, releves d'engagement)
 * ont un libelle ecrit ici. Un identifiant technique (duree_seance_s, temps_actif, tache_sortie, engagement 1...) ne doit
 * jamais atteindre une page : tests/observation/libelles.test.js le verrouille.
 */

const RELEVES = ["début", "milieu", "fin"];

const CHAMPS_DE_CONTEXTE: Record<string, string> = {
  effectif_present: "Effectif présent",
  duree_seance_s: "Durée totale de la séance",
  temps_actif_s: "Temps d'apprentissage actif",
  temps_mort_s: "Temps mort",
  reussites_sortie: "Tâche de sortie (réussites)",
};

/** Libelle d'un champ de fiche : champ de contexte, releve d'engagement « engagement N », ou code de mesure du referentiel. */
export function libelleChamp(ref: Referentiel, nom: string): string {
  if (CHAMPS_DE_CONTEXTE[nom]) return CHAMPS_DE_CONTEXTE[nom];
  const releve = /^engagement (\d)$/.exec(nom);
  if (releve) return `Engagement, relevé ${releve[1]} (${RELEVES[Number(releve[1]) - 1] ?? "?"})`;
  const defs = ((ref as unknown as { mesures?: { code: string; libelle: string }[] }).mesures ?? []);
  return defs.find((m) => m.code === nom)?.libelle ?? nom;
}

/** « I7 — Évaluation formative en cours de séance » ; le code seul si l'indicateur est inconnu du referentiel. */
export function intituleIndicateur(ref: Referentiel, code: string): string {
  const i = ref.indicateurs.find((x) => x.code === code);
  return i ? `${code} — ${i.libelle}` : code;
}

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** « 2026-12-08 » -> « 8 décembre 2026 » (calcul direct : ni fuseau, ni objet Date, ni locale du serveur). */
export function formaterDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return "date inconnue";
  return `${Number(m[3])}${m[3] === "01" ? "er" : ""} ${MOIS[Number(m[2]) - 1]} ${m[1]}`;
}

/** « 10:30:00 » -> « 10 h 30 » ; null si non renseigne. */
export function formaterHoraire(h: string | null | undefined): string | null {
  const m = /^(\d{2}):(\d{2})/.exec(h ?? "");
  return m ? `${Number(m[1])} h ${m[2]}` : null;
}

const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n === 1 ? un : plusieurs}`;

/**
 * Message de refus d'une soumission, pour un utilisateur : une fiche VIDE a sa propre phrase (une liste de quarante puces ne dit
 * rien de plus que « remplissez le formulaire ») ; une fiche partiellement remplie recoit un COMPTE en tete (« il manque 3 mesures »),
 * puis le detail. Un releve d'engagement manquant compte pour UNE mesure (le taux d'engagement est une seule mesure a trois releves).
 */
export function expliquerRefus(
  ref: Referentiel,
  mesures: { code: string; mesure?: string; message: string }[],
  indicateurs: { code: string; message: string }[],
  fichevide: boolean
): { message: string; details: string[] } {
  if (fichevide) {
    return { message: `La fiche est vide : renseignez les mesures de la séance et positionnez les ${ref.indicateurs.length} indicateurs, puis validez.`, details: [] };
  }
  const manquantes = new Set<string>();
  const autres: string[] = [];
  const manquants: string[] = [];
  for (const e of mesures) {
    if (e.code === "mesure_manquante" || e.code === "effectif_requis") {
      manquantes.add((e.mesure ?? "").replace(/^engagement \d$/, "engagement"));
      manquants.push(e.message);
    } else autres.push(e.message);
  }
  let nbIndicateurs = 0;
  for (const e of indicateurs) {
    if (e.code === "indicateur_manquant") {
      nbIndicateurs++;
      manquants.push(e.message);
    } else autres.push(e.message);
  }
  const morceaux: string[] = [];
  if (manquantes.size) morceaux.push(`il manque ${pluriel(manquantes.size, "mesure", "mesures")}`);
  if (nbIndicateurs) morceaux.push(`${nbIndicateurs === 1 ? "1 indicateur n'est pas positionné" : `${nbIndicateurs} indicateurs ne sont pas positionnés`}`);
  if (autres.length) morceaux.push(`${pluriel(autres.length, "point est à corriger", "points sont à corriger")}`);
  const phrase = morceaux.join(" ; ");
  return { message: `La fiche n'est pas validable : ${phrase.charAt(0).toLowerCase()}${phrase.slice(1)}.`, details: [...autres, ...manquants] };
}

/** Heure (Maroc) d'un instant ISO : « 14 h 05 ». Le fuseau est fixe : le serveur et la tablette peuvent etre ailleurs. */
export function formaterHeureMaroc(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Casablanca", hour: "numeric", minute: "2-digit", hour12: false }).formatToParts(d);
  const h = p.find((x) => x.type === "hour")?.value ?? "";
  const m = p.find((x) => x.type === "minute")?.value ?? "";
  return `${Number(h)} h ${m}`;
}
