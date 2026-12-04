/*
 * Garde amont du lecteur .xlsx (src/import-affectations/garde-archive.ts) : refus AVANT toute decompression.
 * Zip piegees construites ici (zip-fixtures.js) ; canevas reels produits par le generateur de dev (donnees fictives).
 */
import { describe, it, expect, beforeAll } from "vitest";
import { verifierArchive, ArchiveRefusee, LIMITES_PAR_DEFAUT } from "../../src/import-affectations/garde-archive.ts";
import { generate } from "../../src/dev/generate.ts";
import { classeurUnite, fichiersReconstruits } from "../../src/dev/affectations.ts";
import { UNITS } from "../../src/dev/structure.ts";
import { construireZip, classeurAvecFeuille } from "./zip-fixtures.js";

const code = (buf, limites) => {
  try {
    verifierArchive(buf, limites);
    return null;
  } catch (e) {
    if (!(e instanceof ArchiveRefusee)) throw e;
    return e.code;
  }
};
const MO = 1024 * 1024;
const petit = (n) => ({ nom: n, donnees: Buffer.from("<a/>") });

let ds;
beforeAll(() => {
  ds = generate();
});

describe("classeurs LEGITIMES : acceptes, avec de la marge sur les limites", () => {
  it("les 13 canevas generes (un par unite) et les 28 classeurs reconstruits passent", async () => {
    for (const u of UNITS) {
      const rows = ds.assignments.filter((a) => a.unit === u.code);
      expect(code(await classeurUnite(rows))).toBeNull();
    }
    const laayoune = ds.assignments.filter((a) => a.unit === "LAAYOUNE-PRIMAIRE");
    const recon = await fichiersReconstruits(laayoune);
    expect(recon.length).toBe(28);
    for (const f of recon) expect(code(f.contenu), f.fichier).toBeNull();
  });

  it("un canevas reel reste tres en-dessous des limites : ratio < moitie du seuil, taille < dixieme du plafond", async () => {
    const buf = await classeurUnite(ds.assignments.filter((a) => a.unit === "SAFI-LYCEE"));
    const r = verifierArchive(buf);
    expect(r.tailleDecompressee / r.tailleFichier).toBeLessThan(LIMITES_PAR_DEFAUT.ratio / 2);
    expect(r.tailleFichier).toBeLessThan(LIMITES_PAR_DEFAUT.tailleFichier / 10);
  });
});

describe("refus, un par defaut de la garde", () => {
  it("fichier trop volumineux (taille du fichier envoye)", async () => {
    const buf = await classeurUnite(ds.assignments.filter((a) => a.unit === "LAAYOUNE-PRIMAIRE"));
    expect(code(buf, { ...LIMITES_PAR_DEFAUT, tailleFichier: 100 })).toBe("taille_fichier");
  });

  it("pas une archive : octets quelconques, fichier trop court, archive tronquee", async () => {
    expect(code(Buffer.from("ceci n'est certainement pas un classeur xlsx, juste du texte"))).toBe("pas_un_zip");
    expect(code(Buffer.from("PK"))).toBe("pas_un_zip");
    const buf = await classeurUnite(ds.assignments.filter((a) => a.unit === "LAAYOUNE-PRIMAIRE"));
    expect(code(buf.subarray(0, buf.length - 30))).toBe("pas_un_zip");
  });

  it("bombe : une entree decompressee trop grande", () => {
    expect(code(classeurAvecFeuille(40 * MO))).toBe("taille_entree");
  });

  it("bombe : somme des entrees trop grande, aucune entree seule ne depassant", () => {
    const zip = construireZip([0, 1, 2].map((i) => ({ nom: `p${i}.xml`, donnees: Buffer.alloc(20 * MO, 0x20) })));
    expect(code(zip, { ...LIMITES_PAR_DEFAUT, ratio: 1e9 })).toBe("taille_decompressee");
  });

  it("bombe : taux de compression suspect (20 Mo de blancs dans quelques Ko)", () => {
    expect(code(classeurAvecFeuille(20 * MO))).toBe("ratio");
  });

  it("trop d'entrees", () => {
    const zip = construireZip(Array.from({ length: 201 }, (_, i) => petit(`e${i}.xml`)));
    expect(code(zip)).toBe("trop_d_entrees");
  });

  it("entree chiffree, methode inconnue", () => {
    expect(code(construireZip([{ ...petit("a.xml"), flags: 1 }]))).toBe("chiffre");
    expect(code(construireZip([{ ...petit("a.xml"), methode: 12 }]))).toBe("methode");
  });

  it("noms d'entree douteux (remontee de repertoire, chemin absolu, antislash) et noms dupliques", () => {
    for (const nom of ["../evil.xml", "xl/../../evil.xml", "/abs.xml", "a\\b.xml"]) {
      expect(code(construireZip([petit(nom)])), nom).toBe("nom_invalide");
    }
    expect(code(construireZip([petit("a.xml"), petit("a.xml")]))).toBe("nom_duplique");
  });

  it("zip64 refuse (sentinelle dans la fin de repertoire)", () => {
    const zip = construireZip([petit("a.xml")]);
    zip.writeUInt16LE(0xffff, zip.length - 22 + 10);
    expect(code(zip)).toBe("zip64");
  });

  it("en-tete local different du repertoire central : incoherent", () => {
    const zip = construireZip([petit("a.xml")]);
    zip.writeUInt32LE(999999, 22); // taille decompressee de l'en-tete local
    expect(code(zip)).toBe("incoherent");
  });

  it("entrees dont les donnees se chevauchent (zip a donnees partagees) : refuse", () => {
    const zip = construireZip([petit("a.xml"), { nom: "b.xml", donnees: Buffer.from("<a/>"), chevauche: 0 }]);
    expect(code(zip)).toBe("chevauchement");
  });
});

describe("TEMOINS : la garde est ce qui arrete la bombe (limites relachees => acceptee)", () => {
  it("la meme bombe de ratio passe quand les limites sont levees ; le refus vient donc bien de la garde", () => {
    const bombe = classeurAvecFeuille(20 * MO);
    expect(code(bombe)).toBe("ratio");
    const levees = { ...LIMITES_PAR_DEFAUT, ratio: 1e9, tailleEntree: 1e9, tailleDecompressee: 1e9 };
    expect(code(bombe, levees)).toBeNull();
  });

  it("la garde ne decompresse rien : une bombe de 500 Mo declares est jugee en quelques millisecondes", () => {
    const bombe = classeurAvecFeuille(1, { declare: 500 * MO }); // declare 500 Mo, contient 1 octet
    const t0 = performance.now();
    expect(code(bombe)).toBe("taille_entree");
    expect(performance.now() - t0).toBeLessThan(200);
  });
});
