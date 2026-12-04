/*
 * Adaptateur du referentiel enseignants (format PROVISOIRE, isole dans src/referentiel/adaptateur.ts).
 * Verifie : aller-retour, rejet d'un en-tete different (aucun mapping devine), lignes mal formees signalees
 * avec leur numero.
 */
import { describe, it, expect } from "vitest";
import { ecrireProvisoire, lireProvisoire, ENTETE_PROVISOIRE } from "../../src/referentiel/adaptateur";

const T = (n) => ({
  matricule: `FICT-AD-${n}`, nom: `Fictif ${n}`, prenom: "Enseignant", emploi: "Enseignant",
  discipline: "Francais", code_discipline: "FR", site: "BENGUERIR", cycle: "PRIMAIRE",
});

describe("adaptateur du referentiel enseignants (format provisoire)", () => {
  it("aller-retour sans perte", () => {
    const lignes = [T(1), T(2)];
    const lu = lireProvisoire(ecrireProvisoire(lignes));
    expect(lu.erreurs).toEqual([]);
    expect(lu.lignes).toEqual(lignes);
  });

  it("les cles lues sont EXACTEMENT celles attendues par load_teacher_referentiel (independantes du format de fichier)", () => {
    expect(Object.keys(lireProvisoire(ecrireProvisoire([T(1)])).lignes[0])).toEqual([...ENTETE_PROVISOIRE]);
  });

  it("BOM et fins de ligne LF acceptes", () => {
    const texte = "﻿" + ecrireProvisoire([T(1)]).replace(/\r\n/g, "\n");
    expect(lireProvisoire(texte).lignes).toEqual([T(1)]);
  });

  it("en-tete different : refus net, aucun mapping devine", () => {
    const lu = lireProvisoire("Matricule;Nom;Prenom\nFICT-AD-1;a;b\n");
    expect(lu.lignes).toEqual([]);
    expect(lu.erreurs).toEqual([{ ligne: 1, message: expect.stringContaining("en-tete inattendu") }]);
  });

  it("fichier vide refuse ; ligne a mauvais nombre de colonnes signalee avec son numero, les autres lues", () => {
    expect(lireProvisoire("").erreurs[0]).toMatchObject({ ligne: 1 });
    const texte = ecrireProvisoire([T(1)]) + "FICT-AD-2;trop;court\r\n" + ecrireProvisoire([T(3)]).split("\r\n")[1] + "\r\n";
    const lu = lireProvisoire(texte);
    expect(lu.erreurs).toEqual([{ ligne: 3, message: expect.stringContaining("8 colonnes") }]);
    expect(lu.lignes.map((l) => l.matricule)).toEqual(["FICT-AD-1", "FICT-AD-3"]);
  });
});
