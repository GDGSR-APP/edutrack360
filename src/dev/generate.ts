/*
 * Generateur de donnees FICTIVES - noyau pur (aucun acces base, aucun
 * fichier). Entierement fabrique : pas de code massar, pas de nom, aucune
 * derivation de la production. Les eleves n'ont que des codes opaques
 * (uuid deterministes). Meme parametres + meme graine => memes donnees.
 *
 * La moyenne matiere-periode ci-dessous est la MOYENNE ARITHMETIQUE SIMPLE
 * des evaluations comptees : convention de DEV pour avoir des valeurs
 * coherentes, PAS la regle de calcul officielle (arbitrages I4, I7 et
 * cascade en attente). Le zero n'est traite d'aucune facon eliminatoire.
 */
import { detUuid, rngFrom } from "./prng";
import {
  UNITS,
  LEVELS_BY_CYCLE,
  SCALE_BY_CYCLE,
  SUBJECTS_BY_CYCLE,
  evaluationsFor,
  countsInAverage,
  periodOf,
  type PeriodCode,
  type UnitDef,
} from "./structure";

export interface Params {
  classesParNiveau: number;
  elevesParClasse: number;
  graine: string;
  anneeScolaire: string;
}

// Defaut petit : 13 unites x 3 niveaux x 1 classe x ~12 eleves (+ cas limites).
export const DEFAUTS: Params = {
  classesParNiveau: 1,
  elevesParClasse: 12,
  graine: "dev",
  anneeScolaire: "2026-2027",
};

export interface ClassRec {
  unit: string;
  level: string;
  name: string;
  petit: boolean;
}
export interface Enrollment {
  student: string;
  unit: string;
  level: string;
  className: string;
  periods: PeriodCode[];
  statut: "actif" | "arrive_s2" | "transfere_sortant" | "transfere_inter_unite_sortant" | "transfere_inter_unite_entrant";
}
export interface EvalRec {
  student: string;
  unit: string;
  level: string;
  className: string;
  subject: string;
  period: PeriodCode;
  evaluation: string;
  value: number;
  scale: number;
  countsInAverage: boolean;
}
export interface GradeRec {
  student: string;
  unit: string;
  className: string;
  subject: string;
  period: PeriodCode;
  value: number;
  scale: number;
}
export interface AvgRec {
  student: string;
  unit: string;
  className: string;
  subject: string | null;
  period: PeriodCode;
  value: number;
  threshold: number;
  kind: "subject" | "general";
}
export interface Assignment {
  unit: string;
  level: string;
  className: string;
  subject: string;
  /** Matricule de l'ENSEIGNANT (fictif, jamais un vrai format). */
  matricule: string;
  nom: string;
  prenom: string;
  anneeScolaire: string;
  /** AAAA-MM-JJ (dates Excel reelles dans le classeur). */
  dateDebut: string;
  /** AAAA-MM-JJ, ou "" = jusqu'a la fin de l'annee scolaire. */
  dateFin: string;
}
/** Referentiel officiel des enseignants (fictif ici) : source de verite, l'import ne cree jamais d'enseignant. */
export interface TeacherRef {
  matricule: string;
  nom: string;
  prenom: string;
  emploi: string;
  discipline: string;
  codeDiscipline: string;
  site: string;
  cycle: string;
}
export interface CasLimite {
  cas: "notes_manquantes" | "arrivee_s2" | "zero" | "transfert_sortant" | "transfert_inter_unite" | "classe_petit_effectif" | "enseignant_deux_unites" | "enseignant_sans_affectation";
  unit: string;
  className: string;
  student: string | null;
  detail: string;
}
export interface Dataset {
  params: Params;
  units: UnitDef[];
  classes: ClassRec[];
  enrollments: Enrollment[];
  evals: EvalRec[];
  grades: GradeRec[];
  averages: AvgRec[];
  assignments: Assignment[];
  /** Referentiel des enseignants : tous les enseignants affectes + un enseignant SANS affectation. */
  teachers: TeacherRef[];
  casLimites: CasLimite[];
}

/** Disciplines fermees du canevas (liste deroulante) : code interne -> libelle sans accent. */
export const DISCIPLINES_CANEVAS: Record<string, string> = { ARABE: "Arabe", FRANCAIS: "Francais", MATHS: "Mathematiques" };

const r2 = (x: number) => Math.round(x * 100) / 100;
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

export function generate(partial: Partial<Params> = {}): Dataset {
  const params = { ...DEFAUTS, ...partial };
  if (!Number.isInteger(params.classesParNiveau) || params.classesParNiveau < 1 || params.classesParNiveau > 20)
    throw new Error("classesParNiveau doit etre un entier entre 1 et 20");
  if (!Number.isInteger(params.elevesParClasse) || params.elevesParClasse < 6)
    throw new Error("elevesParClasse doit etre un entier >= 6 (les cas limites occupent 5 places de la premiere classe)");

  const ds: Dataset = {
    params,
    units: UNITS,
    classes: [],
    enrollments: [],
    evals: [],
    grades: [],
    averages: [],
    assignments: [],
    teachers: [],
    casLimites: [],
  };

  // --- Classes et eleves -------------------------------------------------
  const studentIdx = new Map<string, string[]>(); // "unit|class" -> codes
  for (const unit of UNITS) {
    const levels = LEVELS_BY_CYCLE[unit.cycle];
    for (const level of levels) {
      for (let c = 0; c < params.classesParNiveau; c++) {
        const name = `${level}-${String.fromCharCode(65 + c)}`;
        ds.classes.push({ unit: unit.code, level, name, petit: false });
        const jitter = Math.floor(rngFrom(params.graine, "effectif", unit.code, name)() * 5) - 2;
        const n = Math.max(6, params.elevesParClasse + jitter);
        const codes: string[] = [];
        for (let i = 0; i < n; i++) {
          const code = detUuid("eleve", unit.code, name, String(i));
          codes.push(code);
          ds.enrollments.push({ student: code, unit: unit.code, level, className: name, periods: ["S1", "S2"], statut: "actif" });
        }
        studentIdx.set(`${unit.code}|${name}`, codes);
      }
    }
    // Classe a effectif tres faible : une par unite, sur le premier niveau.
    const petit = `${levels[0]}-Z`;
    ds.classes.push({ unit: unit.code, level: levels[0], name: petit, petit: true });
    const petitCodes = [0, 1].map((i) => detUuid("eleve", unit.code, petit, String(i)));
    petitCodes.forEach((code) =>
      ds.enrollments.push({ student: code, unit: unit.code, level: levels[0], className: petit, periods: ["S1", "S2"], statut: "actif" })
    );
    studentIdx.set(`${unit.code}|${petit}`, petitCodes);
    ds.casLimites.push({ cas: "classe_petit_effectif", unit: unit.code, className: petit, student: null, detail: "2 eleves" });
  }

  // --- Cas limites (positions fixes, independantes du volume) -------------
  const mod = (unit: string, className: string, idx: number, f: (e: Enrollment) => void) => {
    const code = studentIdx.get(`${unit}|${className}`)![idx];
    f(ds.enrollments.find((e) => e.student === code && e.className === className)!);
    return code;
  };
  const caseNotes = new Map<string, "manquantes">();
  const caseZero = new Map<string, true>();
  for (const unit of UNITS) {
    const first = `${LEVELS_BY_CYCLE[unit.cycle][0]}-A`;
    const s0 = studentIdx.get(`${unit.code}|${first}`)![0];
    caseNotes.set(s0, "manquantes");
    ds.casLimites.push({ cas: "notes_manquantes", unit: unit.code, className: first, student: s0, detail: "aucune note en 2e et 3e matieres ; evaluations CC2/CC4 absentes en 4e matiere" });
    const s1 = mod(unit.code, first, 1, (e) => { e.periods = ["S2"]; e.statut = "arrive_s2"; });
    ds.casLimites.push({ cas: "arrivee_s2", unit: unit.code, className: first, student: s1, detail: "aucune ligne en S1, notes en S2 seulement" });
    const s2 = mod(unit.code, first, 2, (e) => { e.periods = ["S1"]; e.statut = "transfere_sortant"; });
    ds.casLimites.push({ cas: "transfert_sortant", unit: unit.code, className: first, student: s2, detail: "inscrit puis transfere : notes en S1 seulement" });
    if (unit.cycle === "LYCEE") {
      const s3 = studentIdx.get(`${unit.code}|2BAC-A`)![0];
      caseZero.set(s3, true);
      ds.casLimites.push({ cas: "zero", unit: unit.code, className: "2BAC-A", student: s3, detail: "premiere matiere : toutes les evaluations de S2 a 0 (moyenne = 0, distincte d'une note absente)" });
    }
  }
  // Transfert entre deux unites du reseau : meme code eleve, S1 dans l'une, S2 dans l'autre.
  {
    const from = "SAFI-COLLEGE", to = "YOUSSOUFIA-COLLEGE", cls = "1AC-A";
    const code = mod(from, cls, 4, (e) => { e.periods = ["S1"]; e.statut = "transfere_inter_unite_sortant"; });
    ds.enrollments.push({ student: code, unit: to, level: "1AC", className: cls, periods: ["S2"], statut: "transfere_inter_unite_entrant" });
    ds.casLimites.push({ cas: "transfert_inter_unite", unit: from, className: cls, student: code, detail: `S1 dans ${from}/${cls}, S2 dans ${to}/${cls} (meme code eleve dans deux unites)` });
  }

  // --- Evaluations, notes, moyennes ---------------------------------------
  const unitByCode = new Map(UNITS.map((u) => [u.code, u]));
  for (const enr of ds.enrollments) {
    const unit = unitByCode.get(enr.unit)!;
    const scale = SCALE_BY_CYCLE[unit.cycle];
    const subjects = SUBJECTS_BY_CYCLE[unit.cycle];
    const rng = rngFrom(params.graine, "notes", enr.student);
    const base = 6 + rng() * 10; // niveau de l'eleve, sur 20
    const evalList = evaluationsFor(enr.level);
    const subjectAvgByPeriod = new Map<PeriodCode, number[]>();
    for (const period of enr.periods) {
      subjectAvgByPeriod.set(period, []);
      subjects.forEach((subject, si) => {
        if (caseNotes.has(enr.student) && (si === 1 || si === 2)) return;
        const counted: number[] = [];
        for (const ev of evalList) {
          if (periodOf(ev) !== period) continue;
          if (caseNotes.has(enr.student) && si === 3 && (ev === "CC2" || ev === "CC4")) continue;
          let value: number;
          if (caseZero.has(enr.student) && si === 0 && period === "S2") value = 0;
          else value = Math.min(scale, Math.max(0, r2(((base + (rng() - 0.5) * 6) * scale) / 20)));
          const counts = countsInAverage(enr.level, ev);
          ds.evals.push({ student: enr.student, unit: enr.unit, level: enr.level, className: enr.className, subject, period, evaluation: ev, value, scale, countsInAverage: counts });
          if (counts) counted.push(value);
        }
        if (counted.length === 0) return;
        const value = r2(mean(counted));
        ds.grades.push({ student: enr.student, unit: enr.unit, className: enr.className, subject, period, value, scale });
        ds.averages.push({ student: enr.student, unit: enr.unit, className: enr.className, subject, period, value, threshold: scale / 2, kind: "subject" });
        subjectAvgByPeriod.get(period)!.push(value);
      });
      const vals = subjectAvgByPeriod.get(period)!;
      if (vals.length > 0)
        ds.averages.push({ student: enr.student, unit: enr.unit, className: enr.className, subject: null, period, value: r2(mean(vals)), threshold: scale / 2, kind: "general" });
    }
  }

  // --- Affectations enseignant x classe x matiere -------------------------
  const POOL = 6;
  for (const unit of UNITS) {
    const subjects = SUBJECTS_BY_CYCLE[unit.cycle];
    ds.classes
      .filter((c) => c.unit === unit.code)
      .forEach((cls, ci) => {
        subjects.forEach((subject, si) => {
          // Liste fermee du canevas : Francais, Arabe, Mathematiques (sans accent). Les autres
          // matieres du cycle existent pour les notes mais ne sont pas des disciplines du canevas.
          if (!(subject in DISCIPLINES_CANEVAS)) return;
          const n = String(((ci + si) % POOL) + 1).padStart(3, "0");
          ds.assignments.push({
            unit: unit.code,
            level: cls.level,
            className: cls.name,
            subject: DISCIPLINES_CANEVAS[subject],
            matricule: `FICT-${String(UNITS.indexOf(unit) + 1).padStart(2, "0")}-${n}`,
            nom: `Fictif ${unit.code} ${n}`,
            prenom: "Enseignant",
            anneeScolaire: params.anneeScolaire,
            // Periode de l'affectation : hypothese de dev (annee scolaire entiere), pas une regle metier.
            dateDebut: `${params.anneeScolaire.slice(0, 4)}-09-07`,
            // date_fin vide = jusqu'a la fin de l'annee scolaire ; une ligne sur sept a une fin anticipee.
            dateFin: (ci + si) % 7 === 0 ? `${params.anneeScolaire.slice(5, 9)}-01-30` : "",
          });
        });
      });
  }

  // Un enseignant affecte dans DEUX unites : meme identite (matricule), une
  // ligne dans le fichier de chaque directeur. L'import doit le supporter.
  {
    const unites = ["BENGUERIR-COLLEGE", "BENGUERIR-LYCEE"];
    const partage = { matricule: "FICT-PARTAGE-001", nom: "Fictif Partage 001", prenom: "Enseignant" };
    for (const u of unites) {
      const a = ds.assignments.find((x) => x.unit === u && x.subject === "Francais")!;
      Object.assign(a, partage);
    }
    ds.casLimites.push({
      cas: "enseignant_deux_unites",
      unit: unites[0],
      className: "",
      student: null,
      detail: `${partage.matricule} affecte dans ${unites.join(" et ")} (Francais, premiere classe de chaque unite)`,
    });
  }

  // Referentiel officiel (fictif) : un enregistrement par matricule affecte...
  const vus = new Map<string, TeacherRef>();
  for (const a of ds.assignments) {
    if (vus.has(a.matricule)) continue;
    const u = UNITS.find((x) => x.code === a.unit)!;
    vus.set(a.matricule, {
      matricule: a.matricule, nom: a.nom, prenom: a.prenom, emploi: "Enseignant",
      discipline: a.subject, codeDiscipline: `DISC-${a.subject.toUpperCase()}`, site: a.unit, cycle: u.cycle,
    });
  }
  ds.teachers = [...vus.values()];
  // ... plus un enseignant SANS affectation : invisible des vues de perimetre, visible de l'administrateur central.
  ds.teachers.push({
    matricule: "FICT-00-001", nom: "Fictif Sans Affectation 001", prenom: "Enseignant", emploi: "Enseignant",
    discipline: "Francais", codeDiscipline: "DISC-FRANCAIS", site: "BENGUERIR-COLLEGE", cycle: "COLLEGE",
  });
  ds.casLimites.push({
    cas: "enseignant_sans_affectation", unit: "BENGUERIR-COLLEGE", className: "", student: null,
    detail: "FICT-00-001 present dans le referentiel, aucune affectation : invisible des vues de perimetre",
  });
  return ds;
}
