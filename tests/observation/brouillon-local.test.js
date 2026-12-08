/*
 * Filet de securite local d'une fiche (src/observation/brouillon-local.ts) : cle par utilisateur ET par fiche, relecture defensive,
 * reprise proposee (jamais appliquee en silence), nettoyage complet a la deconnexion. Aucun test voisin. Consigne du directeur de
 * projet : « Tu peux enchainer l'etape 5 » (filet local + deconnexion).
 */
import { describe, it, expect } from "vitest";
import {
  cleBrouillon, estCleBrouillon, aEffacerALaDeconnexion, emballer, deballer, etatDepuisBrouillon, apporteQuelqueChose, serveurPlusRecent, CLE_V0,
} from "../../src/observation/brouillon-local.ts";
import { construirePatch, depuisLigne } from "../../src/observation/fiche.ts";

const LIGNE = {
  revision: 4, effectif_present: 26, duree_prevue_s: 3000, objet: null, duree_seance_s: null, temps_actif_s: null, temps_mort_s: null,
  engages_1: null, engages_2: null, engages_3: null, reussites_sortie: null, mesures: { verifications: 2 }, positionnement: {}, faits: {}, notes: [],
};
const AT = "2026-12-08T17:04:00.000Z";
const patchDe = (surcharge) => ({ ...construirePatch(depuisLigne(LIGNE)), ...surcharge });

describe("cle locale", () => {
  it("une cle par utilisateur ET par fiche : deux comptes sur la meme tablette ne partagent rien", () => {
    expect(cleBrouillon("u1", "f1")).not.toBe(cleBrouillon("u2", "f1"));
    expect(cleBrouillon("u1", "f1")).not.toBe(cleBrouillon("u1", "f2"));
  });
  it("la cle d'un brouillon est reconnue comme telle", () => expect(estCleBrouillon(cleBrouillon("u1", "f1"))).toBe(true));
  it("la deconnexion efface brouillons, chronometres et cle de l'ancienne page, et rien d'autre", () => {
    expect(aEffacerALaDeconnexion(cleBrouillon("u1", "f1"))).toBe(true);
    expect(aEffacerALaDeconnexion("edutrack.chrono.u1.f1")).toBe(true);
    expect(aEffacerALaDeconnexion(CLE_V0)).toBe(true);
    expect(aEffacerALaDeconnexion("autre.application")).toBe(false);
  });
});

describe("emballer / deballer", () => {
  it("aller-retour exact", () => {
    const p = patchDe({ effectif_present: 40 });
    expect(deballer(emballer(4, p, AT))).toEqual({ base: 4, patch: p, at: AT });
  });
  it("un 0 reste un 0 et un null reste un null (absent n'est pas 0)", () => {
    const b = deballer(emballer(4, patchDe({ temps_mort_s: 0, reussites_sortie: null }), AT));
    expect(b.patch.temps_mort_s).toBe(0);
    expect(b.patch.reussites_sortie).toBeNull();
  });
  const ok = { base: 1, at: AT, patch: {} };
  it.each([
    ["null", null], ["vide", ""], ["pas du json", "{"], ["tableau", "[]"], ["base absente", JSON.stringify({ at: AT, patch: {} })],
    ["base negative", JSON.stringify({ ...ok, base: -1 })], ["base decimale", JSON.stringify({ ...ok, base: 1.5 })],
    ["date invalide", JSON.stringify({ ...ok, at: "hier" })], ["patch en tableau", JSON.stringify({ ...ok, patch: [] })],
    ["cle inconnue", JSON.stringify({ ...ok, patch: { evaluateur_id: "x" } })], ["entier negatif", JSON.stringify({ ...ok, patch: { effectif_present: -3 } })],
    ["entier decimal", JSON.stringify({ ...ok, patch: { effectif_present: 2.5 } })], ["entier en texte", JSON.stringify({ ...ok, patch: { engages_1: "12" } })],
    ["objet numerique", JSON.stringify({ ...ok, patch: { objet: 4 } })], ["mesures en tableau", JSON.stringify({ ...ok, patch: { mesures: [] } })],
    ["note sans texte", JSON.stringify({ ...ok, patch: { notes: [{ id: 1 }] } })],
  ])("contenu inattendu (%s) : pas de brouillon, jamais une exception", (_nom, brut) => {
    expect(deballer(brut)).toBeNull();
  });
  it("un patch partiel est accepte", () => expect(deballer(JSON.stringify({ ...ok, patch: { effectif_present: 5 } }))).not.toBeNull());
});

describe("reprise", () => {
  it("la copie recouvre la ligne du serveur champ par champ", () => {
    const e = etatDepuisBrouillon(LIGNE, deballer(emballer(4, patchDe({ effectif_present: 40, engages_2: 0 }), AT)));
    expect(e.effectif_present).toBe(40);
    expect(e.engages).toEqual([null, 0, null]);
    expect(e.duree_prevue_s).toBe(3000);
  });
  it("une copie identique au serveur n'apporte rien : rien a proposer", () => {
    expect(apporteQuelqueChose(LIGNE, deballer(emballer(4, patchDe({}), AT)))).toBe(false);
  });
  it("une copie differente apporte quelque chose", () => {
    expect(apporteQuelqueChose(LIGNE, deballer(emballer(4, patchDe({ effectif_present: 40 }), AT)))).toBe(true);
  });
  it("un 0 saisi la ou le serveur n'a rien apporte quelque chose (0 n'est pas absent)", () => {
    expect(apporteQuelqueChose(LIGNE, deballer(emballer(4, patchDe({ temps_mort_s: 0 }), AT)))).toBe(true);
  });
  it("le serveur est plus recent que la copie : signale (la reprise ecraserait un changement fait ailleurs)", () => {
    expect(serveurPlusRecent({ revision: 6 }, { base: 4, patch: {}, at: AT })).toBe(true);
    expect(serveurPlusRecent({ revision: 4 }, { base: 4, patch: {}, at: AT })).toBe(false);
  });
});
