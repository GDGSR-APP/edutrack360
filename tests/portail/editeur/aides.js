/*
 * Aides communes aux tests de caracterisation de EditeurFiche (jsdom). Pas un fichier de test (pas de suffixe .test) : Vitest ne le collecte pas.
 * Donnees entierement FICTIVES. Le composant est monte avec `mount` de Svelte 5 (pas de testing-library) ; l'horloge et le reseau sont simules.
 * Les reponses du serveur sont fabriquees au format reel d'une action SvelteKit : { type, status, data } ou `data` est une chaine `devalue`,
 * decodee par la doublure de `$app/forms` avec le vrai decodeur `devalue` du portail (jamais un simple JSON.parse du contenu).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";
import { mount, unmount, flushSync } from "svelte";
import * as devalue from "../../../portail/node_modules/devalue/index.js";
import Editeur from "../../../portail/src/lib/EditeurFiche.svelte";

export const REFERENTIEL = JSON.parse(readFileSync(join(process.cwd(), "docs", "referentiel", "referentiel-gdgsr-v1.json"), "utf8"));
export const UTILISATEUR = "00000000-0000-4000-8000-000000000001";
export const FICHE_ID = "11111111-1111-4111-8111-111111111111";
export const CLE_BROUILLON = `edutrack.brouillon.${UTILISATEUR}.${FICHE_ID}`;
export const CLE_CHRONO = `edutrack.chrono.${UTILISATEUR}.${FICHE_ID}`;
/** Instant fige des tests (heure du Maroc, meme jour que les copies locales fabriquees). */
export const MAINTENANT = "2026-12-16T09:30:00+01:00";

export const fiche = (mode = "direct", extra = {}) => ({
  id: FICHE_ID, revision: 1, mode, statut: "brouillon", evaluateur_id: UTILISATEUR, enseignant: "Enseignant Test A",
  discipline: "Mathématiques", classe: "Classe Test 1", date_seance: "2026-12-16", horaire: "09:30:00", hors_delai: false, reouverture_demandee: false, resultat: null,
  referentiel_version_id: "v-test", effectif_present: null, duree_prevue_s: null, objet: null, duree_seance_s: null, temps_actif_s: null, temps_mort_s: null,
  engages_1: null, engages_2: null, engages_3: null, reussites_sortie: null, mesures: {}, positionnement: {}, faits: {}, notes: [], ...extra,
});

/** Chronometres au repos, tels que le composant les ecrit en stockage local. */
export const chronosEnStockage = (surcharge = {}) => JSON.stringify({
  seance: { acc: 0, depuis: null, touche: false }, actif: { acc: 0, depuis: null, touche: false }, mort: { acc: 0, depuis: null, touche: false }, ...surcharge,
});
/** Copie locale (brouillon) telle que le composant l'ecrit. */
export const brouillonEnStockage = (patch, base = 1, at = new Date().toISOString()) => JSON.stringify({ base, patch, at });

let composant = null;
let cible = null;

export function installer() {
  vi.useFakeTimers({ now: new Date(MAINTENANT) });
  localStorage.clear();
  globalThis.__goto = undefined;
  globalThis.__avantNavigation = undefined;
  globalThis.__enhanceSoumission = undefined;
}
export function nettoyer() {
  if (composant) unmount(composant);
  composant = null;
  cible?.remove();
  cible = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

/** Demonte le composant courant (comme une fermeture de page) sans toucher au stockage local ; `monter` peut ensuite le remonter. */
export function demonter() {
  if (composant) unmount(composant);
  composant = null;
  cible?.remove();
  cible = null;
}

export function monter(o = fiche(), { editable = true, referentiel = REFERENTIEL } = {}) {
  cible = document.createElement("div");
  document.body.appendChild(cible);
  composant = mount(Editeur, { target: cible, props: { o, referentiel, editable, userId: UTILISATEUR } });
  flushSync();
  return cible;
}
export const racine = () => cible;

export const etat = () => cible.querySelector('[data-testid="etat-enregistrement"]').textContent.trim();
export const enveloppeCollante = () => cible.querySelector(".collant");
export const aUnAvis = () => enveloppeCollante().classList.contains("avis");
export const champEffectif = () => cible.querySelector('fieldset.corps input[type="text"]');
export const saisir = (element, valeur) => { element.value = valeur; element.dispatchEvent(new Event("input", { bubbles: true })); flushSync(); };
export const saisirEffectif = (valeur) => saisir(champEffectif(), valeur);
/** Les boutons dont le texte est EXACTEMENT `texte` (ou le contient, si `contient`). */
export const boutons = (texte, contient = false) => [...cible.querySelectorAll("button")].filter((b) => (contient ? b.textContent.includes(texte) : b.textContent.trim() === texte));
export const cliquer = (texte, { n = 0, contient = false } = {}) => {
  const b = boutons(texte, contient)[n];
  if (!b) throw new Error(`bouton introuvable : ${texte}`);
  b.click();
  flushSync();
};
/** [minutes, secondes] d'un champ de duree repere par sa legende. */
export const champsDuree = (legende) => {
  const f = [...cible.querySelectorAll("fieldset.duree")].find((x) => x.querySelector("legend").textContent.trim() === legende);
  if (!f) throw new Error(`duree introuvable : ${legende}`);
  const [min, sec] = f.querySelectorAll("input");
  return { min, sec };
};
/** Champ de duree d'une mesure repere par son code (data-testid="mesure-<code>"). */
export const dureeDeMesure = (code) => {
  const [min, sec] = cible.querySelector(`[data-testid="mesure-${code}"] fieldset.duree`).querySelectorAll("input");
  return { min, sec };
};
export const chrono = (nom) => cible.querySelector(`[data-testid="chrono-${nom}"]`).textContent.trim();
export const cleDeStockage = (prefixe) => Object.keys(localStorage).filter((k) => k.startsWith(prefixe));

// ------------------------------------------------------------------ reponses simulees du serveur (format reel d'une action SvelteKit)
const enveloppe = (type, status, donnees) => ({ text: async () => JSON.stringify({ type, status, data: devalue.stringify(donnees) }) });
export const succes = (revision = 2, majLe = "2026-12-16T09:31:00+01:00") => enveloppe("success", 200, { enregistre: { revision, maj_le: majLe } });
export const echec = (cause, message = "message du serveur", status = 409) => enveloppe("failure", status, { cause, message });
export const reponseNonJson = () => ({ text: async () => "<html>connexion</html>" });
/** Reponse JSON valide mais d'un type que le composant n'attend pas (redirection). */
export const reponseInattendue = () => ({ text: async () => JSON.stringify({ type: "redirect", status: 303, location: "/connexion" }) });
/** Session expiree : l'action du serveur fait redirect(303, "/"), que SvelteKit renvoie en JSON { type: "redirect", status, location } (issue #15). */
export const reponseSessionExpiree = () => ({ text: async () => JSON.stringify({ type: "redirect", status: 303, location: "/" }) });
/** Erreur serveur rendue par SvelteKit pour une action (JSON { type: "error", status, error }). */
export const reponseErreurServeur = () => ({ text: async () => JSON.stringify({ type: "error", status: 500, error: { message: "Internal Error" } }) });
export const fetchSimule = (...reponses) => {
  const f = vi.fn();
  reponses.forEach((r, i) => (i === reponses.length - 1 ? f.mockImplementation(async () => (typeof r === "function" ? r() : r)) : f.mockImplementationOnce(async () => (typeof r === "function" ? r() : r))));
  vi.stubGlobal("fetch", f);
  return f;
};
export { vi, flushSync };
