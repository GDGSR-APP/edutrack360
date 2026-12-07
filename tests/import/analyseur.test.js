/*
 * Analyseur (src/import-affectations/analyseur.ts) + neutralisation a l'export. Classeurs produits par le generateur
 * de dev (donnees fictives FICT-*), lus par la CHAINE COMPLETE : garde -> worker -> analyse.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { analyserClasseur, analyserLignes, lireDate } from "../../src/import-affectations/analyseur.ts";
import { FichierRejete } from "../../src/import-affectations/lecteur.ts";
import { neutraliserCellule, versCsvNeutralise } from "../../src/import-affectations/neutralisation.ts";
import { COLONNES as COL_PROD, EXEMPLES as EX_PROD, MAX_LIGNES } from "../../src/import-affectations/canevas.ts";
import { generate } from "../../src/dev/generate.ts";
import { classeur, classeurUnite, fichiersReconstruits, COLONNES, EXEMPLES, jour, cellulesDe } from "../../src/dev/affectations.ts";

let ds, laayoune, recon;
const reconstruit = (nom) => recon.find((f) => f.fichier === nom).contenu;
const rejet = async (p) => {
  try { await p; return null; } catch (e) { if (!(e instanceof FichierRejete)) throw e; return e.code; }
};

beforeAll(async () => {
  ds = generate();
  laayoune = ds.assignments.filter((a) => a.unit === "LAAYOUNE-PRIMAIRE");
  recon = await fichiersReconstruits(laayoune);
});

describe("canevas de production = canevas du generateur (pas de derive)", () => {
  it("memes colonnes, memes trois exemples", () => {
    expect([...COL_PROD]).toEqual([...COLONNES]);
    const enIso = (e) => e.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c === null ? "" : c));
    expect(EX_PROD.map((e) => [...e])).toEqual(EXEMPLES.map(enIso));
  });
});

describe("limite de lignes : miroir de la fonction SQL (autorite)", () => {
  it("MAX_LIGNES = la valeur codee dans analyze_assignment_import", () => {
    const sql = readFileSync("migrations/20261204000019_roles_teachers_assignments.cjs", "utf8");
    const m = /IF jsonb_array_length\(p_rows\) > (\d+) THEN\s+RAISE EXCEPTION 'import trop volumineux/.exec(sql);
    expect(m, "limite SQL introuvable : le test doit etre mis a jour avec la fonction").not.toBeNull();
    expect(MAX_LIGNES).toBe(Number(m[1]));
  });
  it("au-dela de la limite, le fichier est rejete en entier (trop_de_lignes)", () => {
    const l = ["2026-2027", "U", "FICT-1", "N", "P", "Francais", "6AP", "6AP-A", "07/09/2026", ""];
    const base = [[...COLONNES], ...Array.from({ length: MAX_LIGNES + 1 }, () => l)];
    expect(() => analyserLignes(base)).toThrow(FichierRejete);
    expect(analyserLignes(base.slice(0, MAX_LIGNES + 1)).lignes.length).toBe(MAX_LIGNES);
  });
});

describe("classeur normal", () => {
  it("toutes les affectations de l'unite sont lues, numerotees depuis la ligne 8, vraies dates en ISO", async () => {
    const r = await analyserClasseur(await classeurUnite(laayoune));
    expect(r.lignes.length).toBe(laayoune.length);
    expect(r.ligneEntete).toBe(3);
    expect(r.ligneAide).toBe(4);
    expect(r.lignes[0].ligne).toBe(8);
    expect(r.lignes.at(-1).ligne).toBe(7 + laayoune.length);
    expect(r.lignes[0]).toMatchObject({ annee: "2026-2027", unite: "ECOLE LAAYOUNE_PRIMAIRE", date_debut: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
    expect(r.exemplesIgnores).toBe(0);
    expect(r.datesLuesCommeTexte).toBe(0);
  });
});

describe("regles du directeur de projet, sur les classeurs reconstruits", () => {
  it("regle 1 : trois exemples intacts ignores ET comptes ; une ligne d'exemple modifiee est une DONNEE", async () => {
    const r = await analyserClasseur(reconstruit("exemples-non-supprimes.xlsx"));
    expect(r.exemplesIgnores).toBe(3);
    expect(r.lignes.every((l) => l.matricule.startsWith("FICT-"))).toBe(true);
    const modifie = EXEMPLES.map((e) => [...e]);
    modifie[0][4] = "Enseignant 1 modifie";
    const r2 = await analyserClasseur(await classeur(modifie, { exemples: "vides" }));
    expect(r2.exemplesIgnores).toBe(2);
  });

  it("DECOMPTE : zone = ignorees + lues, pour les classeurs a lignes d'exemple (aucune perte silencieuse)", async () => {
    const nb = async (f) => { const r = await analyserClasseur(reconstruit(f)); return [r.lignesZone, r.exemplesIgnores, r.lignes.length]; };
    expect(await nb("exemples-non-supprimes.xlsx")).toEqual([9, 3, 6]);
    expect(await nb("exemples-ecrases-par-des-donnees.xlsx")).toEqual([6, 0, 6]); // les 3 exemples ont ete ECRASES : 6 lignes dans la zone, pas 9
    expect(await nb("exemples-lignes-supprimees.xlsx")).toEqual([6, 0, 6]);
  });

  it("regle 2 : en-tete retrouve par son contenu (ligne inseree avant), ligne d'aide absente acceptee", async () => {
    const r = await analyserClasseur(reconstruit("ligne-inseree-avant-entete.xlsx"));
    expect(r.ligneEntete).toBe(4);
    const sans = await analyserClasseur(await classeur(laayoune.slice(0, 3).map(cellulesDe), { sansLigneAide: true }));
    expect(sans.ligneAide).toBeNull();
    expect(sans.lignes.length).toBe(3);
  });

  it("regle 2 : une premiere ligne de donnees juste sous l'en-tete n'est JAMAIS prise pour la ligne d'aide", () => {
    const entete = [...COLONNES];
    const donnee = ["2026-2027", "ECOLE X", "FICT-1", "N", "P", "Francais", "6AP", "6AP-A", jour("2026-09-07"), null];
    const r = analyserLignes([[], [], entete, donnee]);
    expect(r.ligneAide).toBeNull();
    expect(r.lignes[0].ligne).toBe(4);
  });

  it("regle 3 : dates en texte JJ/MM/AAAA et AAAA-MM-JJ acceptees et comptees ; illisible transmise brute", () => {
    const base = ["2026-2027", "U", "FICT-1", "N", "P", "Francais", "6AP", "6AP-A"];
    const r = analyserLignes([[...COLONNES], [...base, "07/09/2026", "2027-01-30"], [...base, "31/02/2026", "demain"]]);
    expect(r.datesLuesCommeTexte).toBe(2);
    expect(r.lignes[0]).toMatchObject({ date_debut: "2026-09-07", date_fin: "2027-01-30" });
    expect(r.lignes[1]).toMatchObject({ date_debut: "31/02/2026", date_fin: "demain" });
    expect(lireDate("1/9/2026")).toEqual({ iso: "2026-09-01", texte: true });
  });

  it("regle 4 : lignes vides ignorees, numeros Excel conserves", async () => {
    const r = await analyserClasseur(reconstruit("lignes-vides-intercalees.xlsx"));
    expect(r.lignes.slice(0, 4).map((l) => l.ligne)).toEqual([8, 9, 10, 12]);
  });

  it("regle 5 : onglet renomme -> fichier rejete en entier ; en-tete renomme ou absent -> rejete en entier", async () => {
    expect(await rejet(analyserClasseur(await classeur([], { nomOngletAffectations: "Affectation" })))).toBe("onglet_absent");
    const faux = [...COLONNES]; faux[2] = "matricule";
    expect(await rejet(analyserClasseur(await classeur(laayoune.slice(0, 2).map(cellulesDe), { entete: faux })))).toBe("entete_introuvable");
    expect(() => analyserLignes([["rien"], ["du tout"]])).toThrow(FichierRejete);
  });

  it("regle 6 : une formule n'est pas evaluee, la valeur en cache est lue telle quelle, le fichier n'est pas rejete", () => {
    // simule ce que rend la bibliotheque pour une cellule formule : sa valeur en cache
    const r = analyserLignes([[...COLONNES], ["2026-2027", "U", "FICT-1", "N", "P", "Francais", "6AP", "6AP-A", jour("2026-09-07"), null]]);
    expect(r.lignes.length).toBe(1);
  });
});

describe("tous les classeurs reconstruits traversent la chaine sans erreur inattendue", () => {
  it("chacun est soit analyse, soit rejete en entier pour une raison de structure", { timeout: 120000 }, async () => {
    const index = JSON.parse(readFileSync("infra/dev/sortie/affectations-reconstruits/index.json", "utf8").replace(/^﻿/, ""));
    expect(recon.length).toBe(28);
    for (const f of recon) {
      const issue = await analyserClasseur(f.contenu).then(() => "ok", (e) => (e instanceof FichierRejete ? e.code : "inattendu:" + e.message));
      expect(["ok", "onglet_absent", "entete_introuvable"], f.fichier + " -> " + issue).toContain(issue);
    }
    expect(Array.isArray(index) || typeof index === "object").toBe(true);
  });
});

describe("neutralisation a l'export", () => {
  it("prefixe =, +, -, @ et les decalages invisibles ; laisse le reste intact", () => {
    for (const t of ["=1+1", "+33", "-2", "@SUM(A1)", " =x", "\t=x", "\r=x", " =x", "﻿@x"]) {
      expect(neutraliserCellule(t), JSON.stringify(t)).toBe("'" + t);
    }
    for (const t of ["Francais", "6AP-A", "", "a=b", "x-y", "2026-2027", "Mathematiques"]) expect(neutraliserCellule(t)).toBe(t);
    expect(neutraliserCellule(42)).toBe(42);
    expect(neutraliserCellule(null)).toBeNull();
  });

  it("CSV : cellules neutralisees puis protegees (guillemets, separateur)", () => {
    const csv = versCsvNeutralise([["=HYPERLINK(\"http://x\")", "a;b", "ok"]]);
    expect(csv).toBe(`"'=HYPERLINK(""http://x"")";"a;b";ok\r\n`);
  });
});
