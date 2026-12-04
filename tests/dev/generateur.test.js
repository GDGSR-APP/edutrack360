/*
 * Generateur de donnees fictives (src/dev) : noyau pur, sans base.
 * Prouve la structure demandee ET la presence des cas limites - un
 * generateur qui ne produirait que des donnees propres ne prouverait rien.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { generate } from "../../src/dev/generate.ts";
import { evaluationsFor, UNITS, LEVELS_BY_CYCLE } from "../../src/dev/structure.ts";
import ExcelJS from "exceljs";
import {
  COLONNES, ONGLETS, ANNEES, DISCIPLINES, NIVEAUX, EXEMPLES, FORMAT_DATE, LIBELLE_CANEVAS, libelleCanevas,
  classeurUnite, fichiersReconstruits, referentielCsv,
} from "../../src/dev/affectations.ts";

const ds = generate();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("structure", () => {
  it("13 unites, uniquement les niveaux reels", () => {
    expect(ds.units).toHaveLength(13);
    const levels = new Set(ds.classes.map((c) => c.level));
    expect([...levels].sort()).toEqual(["1AC", "1BAC", "2AC", "2BAC", "3AC", "4AP", "5AP", "6AP", "TC"].sort());
  });
  it("chaque unite a ses classes, au cycle correct", () => {
    for (const u of UNITS) {
      const lv = new Set(ds.classes.filter((c) => c.unit === u.code).map((c) => c.level));
      expect([...lv].sort()).toEqual([...LEVELS_BY_CYCLE[u.cycle]].sort());
    }
  });
  it("echelles : primaire sur 10, college et lycee sur 20", () => {
    for (const g of ds.grades) {
      const cycle = UNITS.find((u) => u.code === g.unit).cycle;
      expect(g.scale).toBe(cycle === "PRIMAIRE" ? 10 : 20);
      expect(g.value).toBeGreaterThanOrEqual(0);
      expect(g.value).toBeLessThanOrEqual(g.scale);
    }
  });
  it("structure d'evaluation par niveau", () => {
    for (const l of ["4AP", "5AP", "6AP", "1AC", "2AC", "3AC", "TC", "1BAC", "2BAC"])
      for (const cc of ["CC1", "CC2", "CC3", "CC4"]) expect(evaluationsFor(l)).toContain(cc);
    const has = (ev) => ["4AP", "5AP", "6AP", "1AC", "2AC", "3AC", "TC", "1BAC", "2BAC"].filter((l) => evaluationsFor(l).includes(ev));
    expect(has("EL")).toEqual(["6AP", "3AC"]);
    expect(has("ES1")).toEqual(["1BAC", "2BAC"]);
    expect(has("ES2")).toEqual(["1BAC", "2BAC"]);
    expect(has("EXCERT")).toEqual(["1BAC"]);
  });
  it("EXCERT 1BAC est genere mais sort de la moyenne", () => {
    const ex = ds.evals.filter((e) => e.evaluation === "EXCERT");
    expect(ex.length).toBeGreaterThan(0);
    expect(ex.every((e) => e.level === "1BAC" && e.countsInAverage === false)).toBe(true);
    const e = ex[0];
    const counted = ds.evals.filter((x) => x.student === e.student && x.subject === e.subject && x.period === e.period && x.countsInAverage);
    const g = ds.grades.find((x) => x.student === e.student && x.subject === e.subject && x.period === e.period && x.className === e.className);
    const m = counted.reduce((s, x) => s + x.value, 0) / counted.length;
    expect(g.value).toBeCloseTo(m, 1);
  });
});

describe("cas limites deliberes", () => {
  const cas = (nom) => ds.casLimites.filter((c) => c.cas === nom);
  const rows = (code) => ds.grades.filter((g) => g.student === code);
  it("les six familles de cas sont presentes", () => {
    for (const n of ["notes_manquantes", "arrivee_s2", "zero", "transfert_sortant", "transfert_inter_unite", "classe_petit_effectif", "enseignant_deux_unites"])
      expect(cas(n).length, n).toBeGreaterThan(0);
  });
  it("eleve sans certaines notes : moins de matieres que ses camarades", () => {
    const c = cas("notes_manquantes")[0];
    const mate = ds.grades.filter((g) => g.unit === c.unit && g.className === c.className && g.student !== c.student && g.period === "S1");
    const nMax = Math.max(...Object.values(Object.groupBy(mate, (g) => g.student)).map((a) => a.length));
    expect(rows(c.student).filter((g) => g.period === "S1").length).toBeLessThan(nMax);
  });
  it("arrivee au S2 : aucune ligne en S1, des lignes en S2", () => {
    const c = cas("arrivee_s2")[0];
    expect(rows(c.student).some((g) => g.period === "S1")).toBe(false);
    expect(rows(c.student).some((g) => g.period === "S2")).toBe(true);
  });
  it("transfert sortant : lignes en S1 seulement", () => {
    const c = cas("transfert_sortant")[0];
    expect(rows(c.student).some((g) => g.period === "S1")).toBe(true);
    expect(rows(c.student).some((g) => g.period === "S2")).toBe(false);
  });
  it("transfert inter-unites : meme code, deux unites, S1 puis S2", () => {
    const c = cas("transfert_inter_unite")[0];
    const r = rows(c.student);
    expect(new Set(r.map((g) => g.unit)).size).toBe(2);
    expect(r.filter((g) => g.period === "S1").every((g) => g.unit === c.unit)).toBe(true);
    expect(r.filter((g) => g.period === "S2").every((g) => g.unit !== c.unit)).toBe(true);
  });
  it("zero : une moyenne valant exactement 0 (distincte d'une note absente)", () => {
    for (const c of cas("zero")) expect(rows(c.student).some((g) => g.value === 0 && g.period === "S2")).toBe(true);
    expect(ds.evals.some((e) => e.value === 0)).toBe(true);
  });
  it("enseignant affecte dans deux unites : meme matricule, deux unites distinctes", () => {
    const byMatricule = Object.groupBy(ds.assignments, (a) => a.matricule);
    const multi = Object.entries(byMatricule).filter(([, rows]) => new Set(rows.map((r) => r.unit)).size > 1);
    expect(multi).toHaveLength(1);
    expect(multi[0][1].every((r) => r.nom === multi[0][1][0].nom && r.prenom === multi[0][1][0].prenom)).toBe(true);
    expect(cas("enseignant_deux_unites")).toHaveLength(1);
  });
  it("classe a effectif tres faible : 2 eleves", () => {
    for (const c of cas("classe_petit_effectif")) {
      const n = new Set(ds.enrollments.filter((e) => e.unit === c.unit && e.className === c.className).map((e) => e.student)).size;
      expect(n).toBe(2);
    }
  });
});

describe("fictif, deterministe, rejouable", () => {
  it("aucun identifiant reel : eleves = uuid opaques, aucune colonne de nom/massar", () => {
    for (const e of ds.enrollments) expect(e.student).toMatch(UUID);
    const blob = (JSON.stringify(ds.enrollments) + JSON.stringify(ds.grades) + JSON.stringify(ds.averages)).replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
      "<uuid>"
    );
    expect(blob).not.toMatch(/massar/i);
    expect(blob).not.toMatch(/[A-Z]\d{9}/);
    for (const a of ds.assignments) {
      expect(a.matricule).toMatch(/^FICT-/);
      expect(a.nom).toMatch(/^Fictif /);
    }
  });
  it("memes parametres => memes donnees (rejouable sans doublon)", () => {
    expect(JSON.stringify(generate())).toBe(JSON.stringify(ds));
    const keys = ds.grades.map((g) => [g.student, g.unit, g.className, g.subject, g.period].join("|"));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("le volume est parametrable et les cas limites survivent", () => {
    const big = generate({ classesParNiveau: 3, elevesParClasse: 25 });
    expect(big.grades.length).toBeGreaterThan(ds.grades.length * 2);
    expect(big.casLimites.length).toBe(ds.casLimites.length);
    expect(() => generate({ elevesParClasse: 3 })).toThrow();
  });
  // Les 13 valeurs EXACTES de la colonne code_etablissement du canevas (directeur de projet, 03/12/2026).
  const CANEVAS_13 = [
    "ECOLE BENGUERIR_PRIMAIRE", "ECOLE BENGUERIR_COLLEGE", "ECOLE BENGUERIR_LYCEE",
    "ECOLE SAFI_PRIMAIRE", "ECOLE SAFI_COLLEGE", "ECOLE SAFI_LYCEE",
    "ECOLE YOUSSOUFIA_PRIMAIRE", "ECOLE YOUSSOUFIA_COLLEGE", "ECOLE YOUSSOUFIA_LYCEE",
    "ECOLE KHOURIBGA_COLLEGE", "ECOLE KHOURIBGA_LYCEE", "ECOLE ELJADIDA_PRIMAIRE", "ECOLE LAAYOUNE_PRIMAIRE",
  ];
  const ENTETE_REEL =
    "annee_scolaire;code_etablissement;matricule_enseignant;nom;prenom;discipline;niveau;code_classe;date_debut;date_fin";
  const K = { annee: 0, unite: 1, matricule: 2, nom: 3, prenom: 4, discipline: 5, niveau: 6, classe: 7, debut: 8, fin: 9 };

  // --- lecture d'un classeur (aller-retour reel : on relit les octets produits)
  const lire = async (buf) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    return wb;
  };
  const val = (c) => (c.value === undefined ? null : c.value);
  const ligne = (ws, r) => Array.from({ length: 10 }, (_, i) => val(ws.getCell(r, i + 1)));
  const vide = (l) => l.every((v) => v === null || (typeof v === "string" && v.trim() === ""));
  const donnees = (ws, debut) => {
    const out = [];
    for (let r = debut; r <= ws.rowCount; r++) {
      const l = ligne(ws, r);
      if (!vide(l)) out.push({ r, c: l });
    }
    return out;
  };
  const jjmmaaaa = (d) => (d instanceof Date ? `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}` : d ?? "");
  const enTexte = (l) => l.map((v) => (v instanceof Date ? jjmmaaaa(v) : v ?? "")).join(";");

  const laayoune = () => ds.assignments.filter((a) => a.unit === "LAAYOUNE-PRIMAIRE");

  it("classeur : trois onglets Consignes, Affectations, Listes, dans cet ordre", async () => {
    const wb = await lire(await classeurUnite(laayoune()));
    expect(wb.worksheets.map((w) => w.name)).toEqual([...ONGLETS]);
    expect(ONGLETS).toEqual(["Consignes", "Affectations", "Listes"]);
  });

  it("classeur : titre et sous-titre FUSIONNES (lignes 1-2), EN-TETE exact en ligne 3, aide en italique ligne 4", async () => {
    const ws = (await lire(await classeurUnite(laayoune()))).getWorksheet("Affectations");
    expect(Object.keys(ws._merges).sort()).toEqual(["A1", "A2"]);
    expect(ws.getCell("A1").isMerged && ws.getCell("J2").isMerged).toBe(true);
    expect(COLONNES.join(";")).toBe(ENTETE_REEL);
    expect(ligne(ws, 3).join(";")).toBe(ENTETE_REEL);
    for (let c = 1; c <= 10; c++) {
      expect(typeof ws.getCell(4, c).value, `aide col ${c}`).toBe("string");
      expect(ws.getCell(4, c).font?.italic, `italique col ${c}`).toBe(true);
    }
  });

  it("classeur : lignes 5 a 7 = exemples grises (videes ici), donnees a partir de la LIGNE 8", async () => {
    const ws = (await lire(await classeurUnite(laayoune()))).getWorksheet("Affectations");
    for (const r of [5, 6, 7]) {
      expect(vide(ligne(ws, r)), `ligne ${r}`).toBe(true);
      expect(ws.getCell(r, 1).fill?.fgColor?.argb, `gris ${r}`).toBe("FFD9D9D9");
    }
    const d = donnees(ws, 5);
    expect(d[0].r).toBe(8);
    expect(d).toHaveLength(laayoune().length);
    expect(d.map((x) => x.r)).toEqual(d.map((_, i) => 8 + i)); // contigu : aucune ligne vide intercalee
  });

  it("les trois lignes d'exemple sont celles du directeur de projet, TELLES QUELLES", () => {
    expect(EXEMPLES.map(enTexte)).toEqual([
      "2026-2027;ECOLE LAAYOUNE_PRIMAIRE;X000001;EXEMPLE;Enseignant 1;Francais;6AP;6AP-A;07/09/2026;",
      "2026-2027;ECOLE LAAYOUNE_PRIMAIRE;X000001;EXEMPLE;Enseignant 1;Francais;6AP;6AP-B;07/09/2026;",
      "2026-2027;ECOLE LAAYOUNE_PRIMAIRE;X000002;EXEMPLE;Enseignant 2;Mathematiques;5AP;5AP-A;07/09/2026;30/01/2027",
    ]);
  });

  it("dates : VRAIES dates Excel affichees JJ/MM/AAAA ; date_fin vide = jusqu'a la fin de l'annee", async () => {
    expect(FORMAT_DATE).toBe("dd/mm/yyyy");
    let avecFin = 0;
    for (const u of ds.units) {
      const ws = (await lire(await classeurUnite(ds.assignments.filter((a) => a.unit === u.code)))).getWorksheet("Affectations");
      for (const { c, r } of donnees(ws, 8)) {
        expect(c[K.debut] instanceof Date, `debut ${u.code} l.${r}`).toBe(true);
        expect(ws.getCell(r, 9).numFmt).toBe(FORMAT_DATE);
        expect(ws.getCell(r, 10).numFmt).toBe(FORMAT_DATE);
        if (c[K.fin] === null) continue;
        avecFin++;
        expect(c[K.fin] instanceof Date).toBe(true);
        expect(c[K.fin] > c[K.debut]).toBe(true);
      }
    }
    expect(avecFin).toBeGreaterThan(0); // des fins anticipees existent
    expect(avecFin).toBeLessThan(ds.assignments.length / 2); // mais la plupart sont vides
  });

  it("listes deroulantes : validation de donnees liee a l'onglet Listes (annee, etablissement, discipline, niveau)", async () => {
    const wb = await lire(await classeurUnite(laayoune()));
    const ws = wb.getWorksheet("Affectations");
    const f = (a) => ws.getCell(a).dataValidation;
    for (const a of ["A8", "A504", "A5"]) expect(f(a)).toMatchObject({ type: "list", formulae: ["Listes!$A$2:$A$2"] });
    expect(f("B8")).toMatchObject({ type: "list", formulae: ["Listes!$B$2:$B$14"] });
    expect(f("F8")).toMatchObject({ type: "list", formulae: ["Listes!$C$2:$C$4"] });
    expect(f("G8")).toMatchObject({ type: "list", formulae: ["Listes!$D$2:$D$10"] });
    expect(f("I8")?.type).toBe("date");
    expect(f("J8")?.type).toBe("date");
    expect(f("A505")).toBeFalsy(); // en dehors de la zone validee : rien n'est protege
    const L = wb.getWorksheet("Listes");
    expect([1, 2, 3, 4].map((c) => L.getCell(1, c).value)).toEqual(["annee_scolaire", "code_etablissement", "discipline", "niveau"]);
    const col = (c, n) => Array.from({ length: n }, (_, i) => L.getCell(i + 2, c).value);
    expect(col(1, 1)).toEqual(["2026-2027"]);
    expect(col(2, 13)).toEqual(Object.values(LIBELLE_CANEVAS));
    expect(col(3, 3)).toEqual(["Francais", "Arabe", "Mathematiques"]);
    expect(col(4, 9)).toEqual(["4AP", "5AP", "6AP", "1AC", "2AC", "3AC", "TC", "1BAC", "2BAC"]);
  });

  it("textes REELS du canevas : titre, consigne, couleurs bleu (liste) / jaune (saisie libre)", async () => {
    const wb = await lire(await classeurUnite(laayoune()));
    const ws = wb.getWorksheet("Affectations");
    expect(ws.getCell("A1").value).toBe("Affectations enseignant – classe – matière  |  2026-2027");
    expect(ws.getCell("A2").value).toBe(
      "Une ligne par enseignant, classe et matière. Cellules bleues : liste déroulante. Cellules jaunes : saisie libre. Supprimer les trois lignes d'exemple avant envoi."
    );
    const argb = (a) => ws.getCell(a).fill?.fgColor?.argb;
    for (const a of ["A8", "B8", "F8", "G8", "B300"]) expect(argb(a)).toBe("FFDDEBF7");
    for (const a of ["C8", "D8", "E8", "H8", "I8", "J8", "H300"]) expect(argb(a)).toBe("FFFFF2CC");
    expect(argb("A5")).not.toBe("FFDDEBF7"); // exemples : gris
  });

  it("valeurs fermees respectees dans les 13 classeurs normaux ; unite = libelle du canevas, JAMAIS le code applicatif", async () => {
    expect(ANNEES).toEqual(["2026-2027"]);
    expect([...DISCIPLINES]).toEqual(["Francais", "Arabe", "Mathematiques"]);
    expect(Object.values(LIBELLE_CANEVAS).sort()).toEqual([...CANEVAS_13].sort());
    const unites = new Set();
    let n = 0;
    for (const u of ds.units) {
      const ws = (await lire(await classeurUnite(ds.assignments.filter((a) => a.unit === u.code)))).getWorksheet("Affectations");
      for (const { c } of donnees(ws, 8)) {
        n++;
        unites.add(c[K.unite]);
        expect(ANNEES).toContain(c[K.annee]);
        expect(DISCIPLINES).toContain(c[K.discipline]);
        expect(NIVEAUX).toContain(c[K.niveau]);
        expect(c[K.matricule]).toMatch(/^FICT-/);
        expect(c[K.nom]).toMatch(/^Fictif /);
        expect(c[K.unite]).not.toMatch(/-/);
      }
    }
    expect([...unites].sort()).toEqual([...CANEVAS_13].sort());
    expect(n).toBe(ds.assignments.length);
  });

  it("la cle naturelle matricule + classe + discipline + annee est UNIQUE dans le jeu normal", () => {
    const cles = ds.assignments.map((a) => [a.matricule, a.className, a.subject, a.anneeScolaire].join("|"));
    expect(new Set(cles).size).toBe(cles.length);
  });

  it("ELJADIDA est en un seul mot dans le canevas, EL_JADIDA reste le code applicatif", () => {
    expect(LIBELLE_CANEVAS["EL_JADIDA-PRIMAIRE"]).toBe("ECOLE ELJADIDA_PRIMAIRE");
    expect(libelleCanevas("LAAYOUNE-PRIMAIRE")).toBe("ECOLE LAAYOUNE_PRIMAIRE");
    expect(() => libelleCanevas("INCONNU-PRIMAIRE")).toThrow();
  });

  describe("referentiel des enseignants (fictif) : l'import ne cree jamais d'enseignant", () => {
    it("tout matricule affecte est au referentiel, plus un enseignant SANS affectation", () => {
      const refs = new Set(ds.teachers.map((t) => t.matricule));
      expect(refs.size).toBe(ds.teachers.length);
      for (const a of ds.assignments) expect(refs.has(a.matricule), a.matricule).toBe(true);
      const affectes = new Set(ds.assignments.map((a) => a.matricule));
      const sans = ds.teachers.filter((t) => !affectes.has(t.matricule));
      expect(sans.map((t) => t.matricule)).toEqual(["FICT-00-001"]);
      expect(ds.casLimites.filter((c) => c.cas === "enseignant_sans_affectation")).toHaveLength(1);
      for (const t of ds.teachers) expect(t.matricule + t.nom).toMatch(/FICT-.*Fictif/);
    });
    it("CSV de referentiel : 8 colonnes de la liste officielle, rien de reel", () => {
      const lignes = referentielCsv(ds.teachers).trim().split("\r\n");
      expect(lignes[0]).toBe("matricule;nom;prenom;emploi;discipline;code_discipline;site;cycle");
      expect(lignes).toHaveLength(ds.teachers.length + 1);
      for (const l of lignes.slice(1)) expect(l.split(";")).toHaveLength(8);
    });
  });

  describe("classeurs reconstruits (le mode de defaillance reel) et un par motif de quarantaine", () => {
    let rec;
    const canon = new Set(CANEVAS_13);
    const MOTIFS = [
      "unite_inconnue", "matricule_vide", "matricule_inconnu", "discipline_non_reconnue", "classe_inexistante",
      "niveau_incoherent_avec_le_cycle", "dates_incoherentes", "ligne_incomplete", "doublon_dans_le_fichier",
    ];
    const classesLaayoune = new Set(ds.classes.filter((c) => c.unit === "LAAYOUNE-PRIMAIRE").map((c) => c.name));
    const refs = new Set(ds.teachers.map((t) => t.matricule));
    const disciplines = new Set(DISCIPLINES);
    const ouvre = async (nom) => {
      const f = rec.find((x) => x.fichier === nom);
      expect(f, nom).toBeTruthy();
      return (await lire(f.contenu)).getWorksheet("Affectations");
    };
    const lignesMotif = async (nom) => donnees(await ouvre(nom), 8).map((x) => x.c);
    beforeAll(async () => {
      rec = await fichiersReconstruits(ds.assignments);
    });

    it("chaque motif de quarantaine a au moins UN classeur qui le vise ; noms uniques ; tous des .xlsx lisibles", async () => {
      for (const m of MOTIFS) expect(rec.some((f) => f.motifVise === m), m).toBe(true);
      expect(rec.some((f) => f.motifVise === "fichier_rejete")).toBe(true);
      expect(new Set(rec.map((f) => f.fichier)).size).toBe(rec.length);
      for (const f of rec) {
        expect(f.fichier.endsWith(".xlsx")).toBe(true);
        expect(f.contenu.subarray(0, 2).toString()).toBe("PK"); // zip OOXML
        await lire(f.contenu);
      }
    });

    it("STRUCTURE : exemples non supprimes, supprimes, ecrases ; ligne inseree ; ligne d'aide absente ; lignes vides intercalees", async () => {
      let ws = await ouvre("exemples-non-supprimes.xlsx");
      expect([5, 6, 7].map((r) => enTexte(ligne(ws, r)))).toEqual(EXEMPLES.map(enTexte));
      expect(ligne(ws, 8)[K.matricule]).toMatch(/^FICT-/);
      ws = await ouvre("exemples-lignes-supprimees.xlsx");
      expect(ligne(ws, 3).join(";")).toBe(ENTETE_REEL);
      expect(ligne(ws, 5)[K.matricule]).toMatch(/^FICT-/); // donnees des la ligne 5 : la ligne 8 n'est pas la 1re
      expect(donnees(ws, 5)).toHaveLength(6);
      ws = await ouvre("exemples-ecrases-par-des-donnees.xlsx");
      expect([5, 6, 7, 8, 9, 10].every((r) => String(ligne(ws, r)[K.matricule]).startsWith("FICT-"))).toBe(true);
      ws = await ouvre("ligne-inseree-avant-entete.xlsx");
      expect(ligne(ws, 3)[0]).toBe("ligne inseree par un directeur");
      expect(ligne(ws, 4).join(";")).toBe(ENTETE_REEL);
      ws = await ouvre("ligne-d-aide-supprimee.xlsx");
      expect(ligne(ws, 3).join(";")).toBe(ENTETE_REEL);
      expect(String(ligne(ws, 4)[K.matricule])).toMatch(/^FICT-/);
      ws = await ouvre("lignes-vides-intercalees.xlsx");
      const d = donnees(ws, 8);
      expect(d).toHaveLength(6);
      expect(d.map((x) => x.r)).not.toEqual(d.map((_, i) => 8 + i)); // des trous
    });

    it("STRUCTURE : onglet renomme (plus d'onglet Affectations) et en-tete renomme", async () => {
      const wb = await lire(rec.find((f) => f.fichier === "onglet-renomme.xlsx").contenu);
      expect(wb.getWorksheet("Affectations")).toBeUndefined();
      expect(wb.worksheets.map((w) => w.name)).toContain("Affectations (2)");
      const ws = await ouvre("entete-renomme.xlsx");
      expect(ws.getCell("B3").value).toBe("unite");
    });

    it("VALEURS COLLEES : dates en texte (pas de vraies dates), annee hors liste, espaces insecables/de fin", async () => {
      const d = await lignesMotif("dates-en-texte.xlsx");
      expect(typeof d[0][K.debut]).toBe("string");
      expect(typeof d[1][K.debut]).toBe("string");
      expect(typeof d[2][K.fin]).toBe("string");
      expect(d[3][K.debut] instanceof Date).toBe(true); // le reste du fichier reste sain
      expect((await lignesMotif("annee-hors-liste.xlsx")).some((c) => !ANNEES.includes(c[K.annee]))).toBe(true);
      expect((await lignesMotif("espaces-insecables-colles.xlsx")).every((c) => String(c[K.unite]).includes(" "))).toBe(true);
      expect((await lignesMotif("espaces-de-fin-et-tabulation.xlsx")).every((c) => /[ \t]$/.test(c[K.unite]))).toBe(true);
    });

    it("HORS ZONE VALIDEE ; REFAITS A LA MAIN : unites fautives, code applicatif, EL_JADIDA, minuscules ; deux unites", async () => {
      const ws = await ouvre("lignes-hors-zone-validee.xlsx");
      const hors = donnees(ws, 505);
      expect(hors.length).toBeGreaterThan(0);
      expect(hors.every((x) => x.r > 504 && x.c[K.unite] === null && x.c[K.matricule])).toBe(true);
      expect(donnees(ws, 8).filter((x) => x.r <= 504).every((x) => canon.has(x.c[K.unite]))).toBe(true);
      expect((await lignesMotif("fichier-refait-a-la-main-faute.xlsx")).every((c) => !canon.has(c[K.unite]))).toBe(true);
      expect((await lignesMotif("code-applicatif-colle.xlsx")).every((c) => c[K.unite] === "LAAYOUNE-PRIMAIRE")).toBe(true);
      expect((await lignesMotif("el-jadida-avec-souligne.xlsx")).every((c) => c[K.unite] === "ECOLE EL_JADIDA_PRIMAIRE")).toBe(true);
      const min = await lignesMotif("fichier-refait-a-la-main-minuscules.xlsx");
      expect(min.every((c) => !canon.has(c[K.unite]) && canon.has(c[K.unite].normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()))).toBe(true);
      const deux = await lignesMotif("deux-etablissements-dans-un-fichier.xlsx");
      expect(new Set(deux.map((c) => c[K.unite])).size).toBe(2);
      expect(deux.every((c) => canon.has(c[K.unite]))).toBe(true);
    });

    it("UN classeur par MOTIF : l'anomalie est presente, et elle est la SEULE (le reste du fichier est valide)", async () => {
      const m = async (nom) => lignesMotif(nom);
      expect((await m("motif-matricule-vide.xlsx")).some((c) => c[K.matricule] === null)).toBe(true);
      const inc = await m("motif-matricule-inconnu.xlsx");
      expect(inc.filter((c) => !refs.has(c[K.matricule]))).toHaveLength(1);
      expect((await m("motif-discipline-non-reconnue.xlsx")).filter((c) => !disciplines.has(c[K.discipline]))).toHaveLength(1);
      const cl = await m("motif-classe-inexistante.xlsx");
      expect(cl.filter((c) => !classesLaayoune.has(c[K.classe]))).toHaveLength(1);
      expect(ds.classes.some((c) => c.name === "4AP-Q")).toBe(false); // jamais genere : 4AP-Z existe (petit effectif)
      expect((await m("motif-niveau-incoherent-avec-le-cycle.xlsx")).filter((c) => c[K.niveau] === "2BAC")).toHaveLength(1);
      const ncl = await m("motif-niveau-incoherent-avec-la-classe.xlsx");
      expect(ncl.filter((c) => c[K.classe].slice(0, 3) !== c[K.niveau])).toHaveLength(1);
      expect((await m("avertissement-nom-different-du-referentiel.xlsx")).filter((c) => c[K.nom] === "AUTRE PERSONNE")).toHaveLength(1);
      expect((await m("motif-dates-incoherentes.xlsx")).filter((c) => c[K.fin] && c[K.fin] < c[K.debut])).toHaveLength(1);
      expect((await m("motif-ligne-incomplete.xlsx")).filter((c) => c[K.discipline] === null && c[K.classe] === null)).toHaveLength(1);
      const dbl = (await m("motif-doublon-dans-le-fichier.xlsx")).map((c) => [c[K.matricule], c[K.classe], c[K.discipline], c[K.annee]].join("|"));
      expect(dbl.length - new Set(dbl).size).toBe(1);
      for (const nom of rec.filter((f) => f.cas === "motif").map((f) => f.fichier))
        expect((await m(nom)).every((c) => canon.has(c[K.unite])), nom).toBe(true);
    });

    it("aucun classeur reconstruit n'est identique a un classeur normal ; rien de reel", async () => {
      const normaux = new Set(await Promise.all(ds.units.map(async (u) => (await classeurUnite(ds.assignments.filter((a) => a.unit === u.code))).toString("base64"))));
      for (const f of rec) {
        expect(normaux.has(f.contenu.toString("base64")), f.fichier).toBe(false);
        for (const c of await lignesMotif(f.fichier).catch(() => []))
          for (const v of c) if (typeof v === "string") expect(v, f.fichier).not.toMatch(/@/);
      }
    });
  });
});
