/*
 * Filet de securite local d'une fiche (src/observation/brouillon-local.ts) : cle par utilisateur ET par fiche, relecture defensive,
 * reprise proposee (jamais appliquee en silence), nettoyage complet a la deconnexion. Aucun test voisin. Consigne du directeur de
 * projet : « Tu peux enchainer l'etape 5 » (filet local + deconnexion).
 */
import { describe, it, expect } from "vitest";
import {
  cleBrouillon, estCleBrouillon, aEffacerALaDeconnexion, emballer, deballer, etatDepuisBrouillon, apporteQuelqueChose, serveurPlusRecent, CLE_V0, estPerimee, proprietaireDeLaCle, clesAPurger,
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

// ------------------------------------------------------------------------------------------------ expiration et purge
// Consigne du directeur de projet : copies courtes (fin de journee, pas 24 h) et « PURGE A LA CONNEXION D'UN AUTRE COMPTE :
// toutes les copies qui ne sont pas les siennes partent » (tablette partagee ; la console du navigateur lit tout).
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const F1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const F2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MIDI = Date.parse("2026-06-10T12:00:00Z"); // juin : le Maroc est a UTC+1
const copie = (at) => emballer(4, patchDe({}), at);

describe("expiration : la copie ne survit pas a la journee (heure du Maroc)", () => {
  it.each([
    ["il y a une heure", "2026-06-10T11:00:00Z", false],
    ["ce matin", "2026-06-10T05:00:00Z", false],
    ["hier soir", "2026-06-09T22:00:00Z", true],
    ["il y a 25 h", "2026-06-09T11:00:00Z", true],
    // 23 h 30 UTC = 00 h 30 le lendemain au Maroc (UTC+1 en juin) : « aujourd'hui » se compte en heure du Maroc, pas en UTC
    ["23 h 30 UTC la veille = apres minuit au Maroc", "2026-06-09T23:30:00Z", false],
    ["22 h 30 UTC la veille = avant minuit au Maroc", "2026-06-09T22:30:00Z", true],
  ])("copie de %s : perimee = %j", (_n, at, attendu) => {
    expect(estPerimee(deballer(copie(at)), MIDI)).toBe(attendu);
  });
  it("une copie datee du futur (horloge deregleee) est perimee : on ne garde pas", () => {
    expect(estPerimee(deballer(copie("2026-06-10T20:00:00Z")), MIDI)).toBe(true);
  });
});

describe("cles locales : a qui appartiennent-elles ?", () => {
  it.each([
    [cleBrouillon(U1, F1), U1], [`edutrack.chrono.${U2}.${F2}`, U2],
  ])("%s -> %s", (cle, u) => expect(proprietaireDeLaCle(cle)).toBe(u));
  it.each([["edutrack.brouillon.pas-un-id.x"], ["edutrack.autre"], ["edutrack.brouillon." + U1], [`edutrack.brouillon.${U1}.${F1}.suite`], [""]])("forme inconnue %j : aucun proprietaire", (cle) => {
    expect(proprietaireDeLaCle(cle)).toBeNull();
  });
});

describe("purge a l'ouverture d'une session par un compte", () => {
  const frais = copie("2026-06-10T11:00:00Z");
  const purge = (entrees, user = U1) => clesAPurger(entrees, user, MIDI).sort();
  it("les copies et chronometres d'UN AUTRE compte partent, meme recents et lisibles", () => {
    expect(purge([[cleBrouillon(U2, F2), frais], [`edutrack.chrono.${U2}.${F2}`, "{}"]])).toEqual([cleBrouillon(U2, F2), `edutrack.chrono.${U2}.${F2}`].sort());
  });
  it("les copies fraiches du compte qui se connecte restent (plantage, coupure)", () => {
    expect(purge([[cleBrouillon(U1, F1), frais], [`edutrack.chrono.${U1}.${F1}`, "{}"]])).toEqual([]);
  });
  it("ses propres copies perimees partent", () => {
    expect(purge([[cleBrouillon(U1, F1), copie("2026-06-08T11:00:00Z")]])).toEqual([cleBrouillon(U1, F1)]);
  });
  it("ses propres copies illisibles partent", () => {
    expect(purge([[cleBrouillon(U1, F1), "n'importe quoi"], [cleBrouillon(U1, F2), null]])).toEqual([cleBrouillon(U1, F1), cleBrouillon(U1, F2)].sort());
  });
  it("une cle de l'application de forme inconnue part (fermeture par defaut)", () => {
    expect(purge([["edutrack.mystere", "x"], ["edutrack.brouillon.sans-utilisateur", "x"]])).toEqual(["edutrack.brouillon.sans-utilisateur", "edutrack.mystere"]);
  });
  it("la cle de l'ancienne page de saisie part", () => expect(purge([[CLE_V0, "{}"]])).toEqual([CLE_V0]));
  it("ce qui n'appartient pas a l'application n'est jamais touche", () => {
    expect(purge([["autre.application", "x"], ["theme", "sombre"]])).toEqual([]);
  });
  it("le second inspecteur se connecte : tout ce qui etait au premier part, et seulement cela", () => {
    const stock = [[cleBrouillon(U1, F1), frais], [`edutrack.chrono.${U1}.${F1}`, "{}"], [cleBrouillon(U2, F2), frais], ["theme", "sombre"]];
    expect(purge(stock, U2)).toEqual([cleBrouillon(U1, F1), `edutrack.chrono.${U1}.${F1}`].sort());
  });
});

