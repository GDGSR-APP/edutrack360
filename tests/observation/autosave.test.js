/*
 * Machine a etats de l'enregistrement continu (src/observation/autosave.ts) : une requete a la fois, revision rendue = base suivante,
 * conflit = arret sans nouvel essai, « Enregistre a hh h mm » seulement apres confirmation du serveur. Aucun test voisin.
 * Consigne du directeur de projet : lot 2, enregistrement continu cote serveur, « enregistre a hh:mm / non enregistre ».
 */
import { describe, it, expect } from "vitest";
import { demarrer, transition, peutEnvoyer, libelleAutosave } from "../../src/observation/autosave.ts";

const suite = (s, ...evenements) => evenements.reduce(transition, s);
const modif = { type: "modification" };
const envoi = { type: "envoi" };
const ok = (revision, majLe = "2026-12-08T13:05:00.000Z") => ({ type: "succes", revision, majLe });
const ko = (cause, message) => ({ type: "echec", cause, message });

describe("cycle nominal", () => {
  it("au depart : rien a enregistrer", () => {
    const s = demarrer(3);
    expect(s).toMatchObject({ etat: "inactif", revision: 3, sale: false, enCours: false });
    expect(peutEnvoyer(s)).toBe(false);
  });
  it("une modification rend la fiche « modifie » et enregistrable", () => {
    const s = suite(demarrer(3), modif);
    expect(s.etat).toBe("modifie");
    expect(peutEnvoyer(s)).toBe(true);
  });
  it("l'envoi passe a « enregistrement » et vide le drapeau sale (l'instantane est parti)", () => {
    const s = suite(demarrer(3), modif, envoi);
    expect(s).toMatchObject({ etat: "enregistrement", enCours: true, sale: false });
  });
  it("le succes confirme : « enregistre », revision avancee, horodatage du serveur", () => {
    const s = suite(demarrer(3), modif, envoi, ok(4));
    expect(s).toMatchObject({ etat: "enregistre", revision: 4, enCours: false, sale: false, enregistreLe: "2026-12-08T13:05:00.000Z" });
  });
  it("rien a enregistrer : l'envoi est ignore", () => expect(suite(demarrer(3), envoi)).toEqual(demarrer(3)));
});

describe("une seule requete a la fois", () => {
  it("pendant un enregistrement, un second envoi est refuse", () => {
    const s = suite(demarrer(3), modif, envoi, modif);
    expect(peutEnvoyer(s)).toBe(false);
    expect(transition(s, envoi)).toEqual(s);
  });
  it("une modification faite PENDANT l'enregistrement laisse la fiche « modifie » une fois celui-ci fini", () => {
    const s = suite(demarrer(3), modif, envoi, modif, ok(4));
    expect(s).toMatchObject({ etat: "modifie", sale: true, revision: 4 });
    expect(peutEnvoyer(s)).toBe(true);
  });
  it("la revision rendue par un enregistrement est la base du suivant", () => {
    const s = suite(demarrer(3), modif, envoi, ok(4), modif, envoi, ok(5));
    expect(s.revision).toBe(5);
  });
  it("pendant l'enregistrement, l'affichage reste « Enregistrement… » malgre une modification", () => {
    expect(libelleAutosave(suite(demarrer(3), modif, envoi, modif))).toBe("Enregistrement…");
  });
});

describe("echecs", () => {
  it("un echec reseau : « erreur », la fiche reste sale (rien n'est enregistre), nouvel essai permis", () => {
    const s = suite(demarrer(3), modif, envoi, ko("autre", "reseau"));
    expect(s).toMatchObject({ etat: "erreur", sale: true, enCours: false, revision: 3 });
    expect(peutEnvoyer(s)).toBe(true);
  });
  it("apres une erreur, le nouvel essai repart de la meme revision et peut aboutir", () => {
    const s = suite(demarrer(3), modif, envoi, ko("autre"), envoi, ok(4));
    expect(s).toMatchObject({ etat: "enregistre", revision: 4 });
  });
  it("conflit (EV001) : ARRET, la fiche reste sale, aucun nouvel envoi (il ecraserait l'autre onglet)", () => {
    const s = suite(demarrer(3), modif, envoi, ko("conflit"));
    expect(s).toMatchObject({ etat: "conflit", sale: true });
    expect(peutEnvoyer(s)).toBe(false);
  });
  it("apres un conflit, une modification ne relance rien et la revision n'est pas rafraichie", () => {
    const s = suite(demarrer(3), modif, envoi, ko("conflit"), modif);
    expect(s).toMatchObject({ etat: "conflit", revision: 3 });
    expect(peutEnvoyer(s)).toBe(false);
  });
  it("apres un conflit, une reponse tardive ne rouvre pas l'etat", () => {
    expect(suite(demarrer(3), modif, envoi, ko("conflit"), ok(9)).etat).toBe("conflit");
  });
  it("fiche validee entre-temps (55006) : lecture seule, plus aucun envoi", () => {
    const s = suite(demarrer(3), modif, envoi, ko("etat"));
    expect(s.etat).toBe("lecture_seule");
    expect(peutEnvoyer(s)).toBe(false);
  });
  it("une fiche validee des le chargement est en lecture seule : une modification n'est pas enregistrable", () => {
    const s = suite(demarrer(7, true), modif);
    expect(s.etat).toBe("lecture_seule");
    expect(peutEnvoyer(s)).toBe(false);
  });
});

describe("texte affiche : l'heure vient du serveur, jamais de l'horloge locale", () => {
  it("« Enregistre a 14 h 05 » : 13:05 UTC en juin = 14 h 05 a Casablanca (le fuseau est fixe, pas celui de la tablette)", () => {
    expect(libelleAutosave(suite(demarrer(3), modif, envoi, ok(4, "2026-06-15T13:05:00.000Z")))).toBe("Enregistré à 14 h 05");
  });
  it("aucun « Enregistre » avant la confirmation du serveur", () => {
    for (const s of [demarrer(3), suite(demarrer(3), modif), suite(demarrer(3), modif, envoi)]) expect(libelleAutosave(s)).not.toMatch(/^Enregistré à/);
  });
  it("modifie : « Non enregistre »", () => expect(libelleAutosave(suite(demarrer(3), modif))).toBe("Non enregistré"));
  it("conflit : dit que la fiche a ete modifiee ailleurs", () => expect(libelleAutosave(suite(demarrer(3), modif, envoi, ko("conflit")))).toMatch(/modifiée ailleurs/));
  it("lecture seule : fiche validee", () => expect(libelleAutosave(demarrer(7, true))).toBe("Fiche validée : lecture seule"));
  it("apres un succes puis une nouvelle modification : « Non enregistre », l'ancien horodatage n'est pas presente comme a jour", () => {
    expect(libelleAutosave(suite(demarrer(3), modif, envoi, ok(4), modif))).toBe("Non enregistré");
  });
});
