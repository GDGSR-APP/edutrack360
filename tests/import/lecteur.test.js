/*
 * Lecteur (src/import-affectations/lecteur.ts) : garde amont + worker_thread sous resourceLimits et delai + lecture
 * bornee a l'onglet Affectations. Numeros de ligne : indice + 1 = numero de ligne Excel (read-excel-file comble les
 * lignes vides a partir de l'attribut r de chaque <row>).
 */
import { describe, it, expect, beforeAll } from "vitest";
import { lireOnglet, FichierRejete } from "../../src/import-affectations/lecteur.ts";
import { generate } from "../../src/dev/generate.ts";
import { classeur, classeurUnite, fichiersReconstruits, COLONNES, LIGNE_ENTETE, PREMIERE_LIGNE_DONNEES } from "../../src/dev/affectations.ts";
import { classeurAvecFeuille } from "./zip-fixtures.js";

const MO = 1024 * 1024;
const rejet = async (p) => {
  try {
    await p;
    return null;
  } catch (e) {
    if (!(e instanceof FichierRejete)) throw e;
    return e.code;
  }
};

let ds, laayoune;
beforeAll(() => {
  ds = generate();
  laayoune = ds.assignments.filter((a) => a.unit === "LAAYOUNE-PRIMAIRE");
});

describe("lecture de l'onglet Affectations", () => {
  it("rend les lignes de l'onglet SEUL, l'indice + 1 etant le numero de ligne Excel", async () => {
    const rows = await lireOnglet(await classeurUnite(laayoune));
    expect(rows[0][0]).toBe("Affectations enseignant – classe – matière  |  2026-2027");
    expect(rows[LIGNE_ENTETE - 1].slice(0, 10)).toEqual([...COLONNES]);
    expect(rows[PREMIERE_LIGNE_DONNEES - 1][0]).toBe("2026-2027");
    expect(rows[PREMIERE_LIGNE_DONNEES - 1][8]).toBeInstanceOf(Date); // vraie date Excel
  });

  it("les numeros de ligne survivent aux lignes vides intercalees et a une ligne inseree avant l'en-tete", async () => {
    const recon = await fichiersReconstruits(laayoune);
    const trouve = (nom) => recon.find((f) => f.fichier === nom).contenu;
    const vides = await lireOnglet(trouve("lignes-vides-intercalees.xlsx"));
    const numeros = vides.flatMap((r, i) => (String(r[2] ?? "").startsWith("FICT-") ? [i + 1] : []));
    expect(numeros.slice(0, 4)).toEqual([8, 9, 10, 12]); // le 11 est vide : le trou est conserve
    const insere = await lireOnglet(trouve("ligne-inseree-avant-entete.xlsx"));
    expect(insere[3][0]).toBe("annee_scolaire"); // l'en-tete est maintenant ligne 4
    expect(insere[8][2]).toMatch(/^FICT-/); // et les donnees ligne 9
  });

  it("un onglet renomme est rejete en entier (onglet_absent) : les AUTRES onglets ne sont jamais lus a sa place", async () => {
    expect(await rejet(lireOnglet(await classeur([], { nomOngletAffectations: "Affectation" })))).toBe("onglet_absent");
  });

  it("des octets quelconques sont refuses par la garde, avant tout worker", async () => {
    expect(await rejet(lireOnglet(Buffer.from("texte quelconque, pas un classeur du tout, vraiment pas")))).toBe("archive_refusee");
  });
});

describe("numerotation : une ligne ou une cellule sans attribut r est REFUSEE (jamais un numero de ligne faux)", () => {
  const cell = (r, v) => `<c${r ? ` r="${r}"` : ""} t="inlineStr"><is><t>${v}</t></is></c>`;
  it("ligne sans r : refus numerotation_lignes_absente", async () => {
    const f = classeurAvecFeuille(0, { corps: `<row r="1">${cell("A1", "a")}</row><row>${cell("A9", "b")}</row>` });
    expect(await rejet(lireOnglet(f))).toBe("numerotation_lignes_absente");
  });
  it("cellule sans r : refus numerotation_cellules_absente", async () => {
    const f = classeurAvecFeuille(0, { corps: `<row r="1">${cell("", "a")}</row>` });
    expect(await rejet(lireOnglet(f))).toBe("numerotation_cellules_absente");
  });
  it("TEMOIN : le meme classeur avec ses attributs r est lu ; les balises <cols>/<col> ne declenchent rien", async () => {
    const f = classeurAvecFeuille(0, { corps: `<row r="3">${cell("A3", "a")}</row>` });
    const lu = await lireOnglet(f);
    expect(lu[2][0]).toBe("a");
    expect(lu.length).toBe(3); // lignes 1 et 2 comblees : le numero de ligne 3 est conserve
  });
});

describe("bombes : la garde d'abord, le worker en second rideau", () => {
  it("bombe HONNETE (500 Mo de blancs declares comme tels) : refusee par la garde en quelques ms, sans worker", async () => {
    const bombe = classeurAvecFeuille(5 * MO); // ratio ~ 1000:1 sur 5 Mo
    const t0 = performance.now();
    expect(await rejet(lireOnglet(bombe))).toBe("archive_refusee");
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it("bombe MENTEUSE (300 Mo reels, 1 000 octets declares dans les deux en-tetes) : passe la garde, ARRETEE par le worker, le processus survit", async () => {
    const menteuse = classeurAvecFeuille(300 * MO, { declare: 1000 });
    const avant = process.memoryUsage().rss;
    const t0 = performance.now();
    const code = await rejet(lireOnglet(menteuse, { memoireMo: 128, delaiMs: 20_000 }));
    expect(code).not.toBeNull(); // jamais resolue
    expect(["memoire_depassee", "lecture", "xlsx_invalide", "delai_depasse"]).toContain(code);
    expect(performance.now() - t0).toBeLessThan(25_000);
    // le processus principal n'a pas porte le cout de la decompression (le worker est tue, son tas avec lui)
    expect(process.memoryUsage().rss - avant).toBeLessThan(800 * MO);
  }, 60_000);

  it("delai depasse : le worker est tue et le fichier rejete (delai_depasse)", async () => {
    expect(await rejet(lireOnglet(await classeurUnite(laayoune), { delaiMs: 1 }))).toBe("delai_depasse");
  });

  it("TEMOIN : sans la garde amont, la bombe honnete atteindrait le worker (limites levees => la lecture est tentee)", async () => {
    const bombe = classeurAvecFeuille(5 * MO);
    const levees = { tailleFichier: 1e9, entrees: 1e3, tailleDecompressee: 1e9, tailleEntree: 1e9, ratio: 1e9, ratioSeuil: 0 };
    const lu = await lireOnglet(bombe, { limites: levees });
    expect(lu[0][0]).toBe("x"); // 5 Mo de blancs sont lus sans refus : c'est bien la garde qui protege
  });
});
