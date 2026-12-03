/*
 * Generateur de donnees fictives (src/dev) : noyau pur, sans base.
 * Prouve la structure demandee ET la presence des cas limites - un
 * generateur qui ne produirait que des donnees propres ne prouverait rien.
 */
import { describe, it, expect } from "vitest";
import { generate } from "../../src/dev/generate.ts";
import { evaluationsFor, UNITS, LEVELS_BY_CYCLE } from "../../src/dev/structure.ts";
import { toCsv, COLONNES, LIBELLE_CANEVAS, libelleCanevas, fichiersReconstruits } from "../../src/dev/affectations.ts";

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
  it("canevas d'affectations : une ligne par classe x matiere, colonnes du modele", () => {
    const csv = toCsv(ds.assignments).replace(/^﻿/, "").trim().split("\r\n");
    expect(csv[0]).toBe(COLONNES.join(";"));
    expect(csv.length - 1).toBe(ds.assignments.length);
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
  // Lignes de donnees (sans en-tete), separateur ';' ou ','.
  const lignes = (csv, sep = ";") => csv.replace(/^﻿/, "").trim().split("\r\n").slice(1).map((l) => l.split(sep));
  const cellulesUnite = (csv, sep = ";") => lignes(csv, sep).map((c) => c[K.unite]);

  it("canevas : EN-TETE EXACT du modele reel (10 colonnes, dans l'ordre)", () => {
    expect(COLONNES.join(";")).toBe(ENTETE_REEL);
    expect(toCsv(ds.assignments).replace(/^﻿/, "").split("\r\n")[0]).toBe(ENTETE_REEL);
    for (const c of lignes(toCsv(ds.assignments))) expect(c).toHaveLength(10);
  });

  it("canevas : la colonne d'unite porte le libelle du canevas, JAMAIS le code applicatif", () => {
    expect(Object.values(LIBELLE_CANEVAS).sort()).toEqual([...CANEVAS_13].sort());
    for (const u of ds.units) expect(LIBELLE_CANEVAS[u.code], u.code).toBeTruthy();
    const valeurs = new Set(cellulesUnite(toCsv(ds.assignments)));
    expect([...valeurs].sort()).toEqual([...CANEVAS_13].sort());
    for (const v of valeurs) expect(v).not.toMatch(/-/); // les codes applicatifs portent un tiret
  });

  it("canevas : annee en colonne, matricule ENSEIGNANT renseigne, dates ISO coherentes, identites fictives", () => {
    for (const c of lignes(toCsv(ds.assignments))) {
      expect(c[K.annee]).toBe("2026-2027");
      expect(c[K.matricule]).toMatch(/^FICT-/);
      expect(c[K.nom]).toMatch(/^Fictif /);
      expect(c[K.debut]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c[K.fin]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c[K.debut] < c[K.fin]).toBe(true);
    }
  });

  it("canevas : la cle naturelle matricule + classe + discipline + annee est UNIQUE dans le jeu normal", () => {
    const cles = lignes(toCsv(ds.assignments)).map((c) => [c[K.matricule], c[K.classe], c[K.discipline], c[K.annee]].join("|"));
    // un meme enseignant dans deux UNITES a deux lignes mais des classes distinctes
    expect(new Set(cles).size).toBe(cles.length);
  });

  it("ELJADIDA est en un seul mot dans le canevas, EL_JADIDA reste le code applicatif", () => {
    expect(LIBELLE_CANEVAS["EL_JADIDA-PRIMAIRE"]).toBe("ECOLE ELJADIDA_PRIMAIRE");
    expect(libelleCanevas("LAAYOUNE-PRIMAIRE")).toBe("ECOLE LAAYOUNE_PRIMAIRE");
    expect(() => libelleCanevas("INCONNU-PRIMAIRE")).toThrow();
  });

  describe("fichiers reconstruits (le mode de defaillance reel) et un fichier par motif de quarantaine", () => {
    const rec = fichiersReconstruits(ds.assignments);
    const canon = new Set(CANEVAS_13);
    const sepDe = (f) => (f.fichier.includes("virgules") ? "," : ";");
    const rowsDe = (f) => lignes(f.contenu, sepDe(f));
    const unitesDe = (f) => cellulesUnite(f.contenu, sepDe(f));
    const MOTIFS = [
      "unite_inconnue", "matricule_vide", "discipline_non_reconnue", "classe_inexistante",
      "niveau_incoherent_avec_le_cycle", "dates_incoherentes", "ligne_incomplete", "doublon_dans_le_fichier",
    ];
    const classesLaayoune = new Set(ds.classes.filter((c) => c.unit === "LAAYOUNE-PRIMAIRE").map((c) => c.name));
    it("le code de classe utilise pour classe_inexistante n'existe vraiment dans AUCUNE unite generee", () => {
      expect(ds.classes.some((c) => c.name === "4AP-Q")).toBe(false);
    });
    const disciplines = new Set(ds.assignments.map((a) => a.subject));

    it("chaque motif de quarantaine a au moins UN fichier qui le vise", () => {
      for (const m of MOTIFS) expect(rec.some((f) => f.motifVise === m), m).toBe(true);
      expect(new Set(rec.map((f) => f.fichier)).size).toBe(rec.length);
    });

    it("le fichier de chaque motif contient bien l'anomalie correspondante (et le reste du fichier est sain)", () => {
      const par = (m) => rec.find((f) => f.motifVise === m && f.cas === "motif");
      expect(rowsDe(par("matricule_vide")).some((c) => c[K.matricule] === "")).toBe(true);
      expect(rowsDe(par("discipline_non_reconnue")).some((c) => !disciplines.has(c[K.discipline]))).toBe(true);
      expect(rowsDe(par("classe_inexistante")).some((c) => !classesLaayoune.has(c[K.classe]))).toBe(true);
      expect(rowsDe(par("niveau_incoherent_avec_le_cycle")).some((c) => c[K.niveau] === "2BAC")).toBe(true);
      expect(rowsDe(par("dates_incoherentes")).some((c) => c[K.fin] < c[K.debut])).toBe(true);
      expect(rowsDe(par("ligne_incomplete")).some((c) => c.length < 10)).toBe(true);
      const cles = rowsDe(par("doublon_dans_le_fichier")).map((c) => [c[K.matricule], c[K.classe], c[K.discipline], c[K.annee]].join("|"));
      expect(new Set(cles).size).toBeLessThan(cles.length);
      // une SEULE anomalie par fichier de motif : toutes les autres lignes sont valides (corrigeable sans deviner)
      for (const m of MOTIFS.filter((x) => x !== "unite_inconnue")) {
        const rows = rowsDe(par(m));
        expect(rows.every((c) => canon.has(c[K.unite])), m).toBe(true);
      }
    });

    it("les fichiers 'valeurs collees' et 'refaits a la main' portent leur anomalie d'unite", () => {
      const anomalies = {
        "espaces-insecables-colles.csv": (f) => unitesDe(f).every((u) => u.includes(" ")),
        "espaces-de-fin-et-tabulation.csv": (f) => unitesDe(f).every((u) => /[ \t]$/.test(u)),
        "bom-dans-la-cellule.csv": (f) => unitesDe(f).some((u) => u.includes("﻿")),
        "lignes-hors-zone-validee.csv": (f) => unitesDe(f).some((u) => u.trim() === "") && unitesDe(f).some((u) => canon.has(u)),
        "fichier-refait-a-la-main-faute.csv": (f) => unitesDe(f).every((u) => !canon.has(u)),
        "fichier-refait-a-la-main-minuscules.csv": (f) => unitesDe(f).every((u) => !canon.has(u) && canon.has(u.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase())),
        "code-applicatif-colle.csv": (f) => unitesDe(f).every((u) => u === "LAAYOUNE-PRIMAIRE"),
        "el-jadida-avec-souligne.csv": (f) => unitesDe(f).every((u) => u === "ECOLE EL_JADIDA_PRIMAIRE"),
        "enregistre-par-un-tableur-virgules.csv": (f) => !f.contenu.startsWith("﻿") && f.contenu.split("\r\n")[0] === ENTETE_REEL.replace(/;/g, ","),
        "entete-renomme.csv": (f) => f.contenu.replace(/^﻿/, "").startsWith("annee_scolaire;unite;"),
        "deux-etablissements-dans-un-fichier.csv": (f) => new Set(unitesDe(f)).size === 2 && unitesDe(f).every((u) => canon.has(u)),
      };
      for (const [nom, test] of Object.entries(anomalies)) expect(test(rec.find((f) => f.fichier === nom)), nom).toBe(true);
      // tout fichier reconstruit est soit dans cette table, soit un fichier de motif
      for (const f of rec) expect(f.cas === "motif" || anomalies[f.fichier], f.fichier).toBeTruthy();
    });

    it("aucun fichier reconstruit n'est identique au canevas normal d'une unite ; rien de reel", () => {
      const normaux = new Set(ds.units.map((u) => toCsv(ds.assignments.filter((a) => a.unit === u.code))));
      for (const f of rec) {
        expect(normaux.has(f.contenu), f.fichier).toBe(false);
        expect(f.contenu, f.fichier).not.toMatch(/@/); // plus aucune adresse dans le canevas
        for (const c of rowsDe(f)) if (c[K.matricule]) expect(c[K.matricule], f.fichier).toMatch(/^FICT-/);
      }
    });
  });
});
