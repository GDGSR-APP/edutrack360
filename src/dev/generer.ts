/*
 * Point d'entree du generateur de donnees fictives (DEV LOCAL UNIQUEMENT).
 *
 * Ecrit dans la base applicative DE DEV avec le superutilisateur local
 * (comme les fixtures des tests) ; ne passe PAS par l'ETL et ne lit rien
 * de la production. Garde-fous : refuse de s'executer sans
 * EDUTRACK_DEV_SEED=oui, si la base ne finit pas par "_dev", ou si l'hote
 * n'est pas local/le conteneur de dev.
 *
 *   --classes-par-niveau=N  --eleves-par-classe=N  --graine=TEXTE
 *   --sortie=DOSSIER  (ecrit affectations/<UNITE>.xlsx, affectations-reconstruits/, referentiel-enseignants.csv, cas-limites.json, observations-demo.json, [evaluations.json])
 *   --evaluations     (exporte aussi le detail CC1..EXCERT, sans table cible en base)
 *   --sans-base       (n'ecrit PAS en base : fichiers seulement)
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// Meme exception que src/etl/clients.ts : outil hors couche d'acces applicative.
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import { generate, DEFAUTS, type Dataset, type Params } from "./generate";
import { detUuid } from "./prng";
import { OBSERVATIONS_DEMO } from "./observations-demo";
import { classeurUnite, fichiersReconstruits, referentielCsv } from "./affectations";
import { LEVEL_NAMES, SUBJECT_NAMES, PERIODS, UNITS } from "./structure";

function parseArgs(argv: string[]) {
  const opts: Record<string, string | true> = {};
  for (const a of argv) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a);
    if (!m) throw new Error(`argument inconnu : ${a}`);
    opts[m[1]] = m[2] ?? true;
  }
  return opts;
}

function garde(url: string): void {
  if (process.env.EDUTRACK_DEV_SEED !== "oui") throw new Error("REFUS : EDUTRACK_DEV_SEED=oui requis (outil de dev local uniquement)");
  const u = new URL(url);
  const base = u.pathname.slice(1);
  if (!/_dev$/.test(base)) throw new Error(`REFUS : la base "${base}" ne finit pas par _dev`);
  if (!["base-applicative", "localhost", "127.0.0.1"].includes(u.hostname)) throw new Error(`REFUS : hote "${u.hostname}" non local`);
}

const sh = <T>(rows: T[], f: (r: T) => unknown) => rows.map(f);

async function ecrire(ds: Dataset, client: Client): Promise<Record<string, number>> {
  const year = Number(ds.params.anneeScolaire.slice(0, 4));
  const counts: Record<string, number> = {};
  await client.query("BEGIN");
  try {
    await client.query(
      // cycle EXPLICITE (colonne units.cycle, migration 19) : jamais deduit du code ; pose aussi sur une unite deja la, si elle n'en avait pas
      `INSERT INTO units (id, code, name, cycle) SELECT * FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[])
       ON CONFLICT (code) DO UPDATE SET cycle = EXCLUDED.cycle WHERE units.cycle IS NULL`,
      [sh(UNITS, (u) => detUuid("unit", u.code)), sh(UNITS, (u) => u.code), sh(UNITS, (u) => u.name), sh(UNITS, (u) => u.cycle)]
    );
    const levelCodes = Object.keys(LEVEL_NAMES);
    await client.query(
      `INSERT INTO levels (id, code, name) SELECT * FROM unnest($1::uuid[], $2::text[], $3::text[]) ON CONFLICT (code) DO NOTHING`,
      [levelCodes.map((c) => detUuid("level", c)), levelCodes, levelCodes.map((c) => LEVEL_NAMES[c])]
    );
    const subjCodes = Object.keys(SUBJECT_NAMES);
    await client.query(
      `INSERT INTO subjects (id, code, name) SELECT * FROM unnest($1::uuid[], $2::text[], $3::text[]) ON CONFLICT (code) DO NOTHING`,
      [subjCodes.map((c) => detUuid("subject", c)), subjCodes, subjCodes.map((c) => SUBJECT_NAMES[c])]
    );
    const idOf = async (table: string) =>
      new Map<string, string>((await client.query(`SELECT code, id FROM ${table}`)).rows.map((r) => [r.code, r.id]));
    const unitId = await idOf("units"), levelId = await idOf("levels"), subjectId = await idOf("subjects");

    // Periodes : une par unite et par code.
    const per = UNITS.flatMap((u) => PERIODS.map((p) => ({ u, p })));
    await client.query(
      `INSERT INTO periods (id, unit_id, code, label, starts_on, ends_on)
       SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::date[], $6::date[]) ON CONFLICT (id) DO NOTHING`,
      [
        per.map(({ u, p }) => detUuid("period", u.code, p.code)),
        per.map(({ u }) => unitId.get(u.code)),
        per.map(({ p }) => p.code),
        per.map(({ p }) => p.label),
        per.map(({ p }) => (p.code === "S1" ? `${year}-09-01` : `${year + 1}-02-01`)),
        per.map(({ p }) => (p.code === "S1" ? `${year + 1}-01-31` : `${year + 1}-06-30`)),
      ]
    );
    const classId = (unit: string, name: string) => detUuid("classe", unit, name);
    await client.query(
      `INSERT INTO classes (id, unit_id, level_id, name) SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::uuid[], $4::text[]) ON CONFLICT (id) DO NOTHING`,
      [
        ds.classes.map((c) => classId(c.unit, c.name)),
        ds.classes.map((c) => unitId.get(c.unit)),
        ds.classes.map((c) => levelId.get(c.level)),
        ds.classes.map((c) => c.name),
      ]
    );
    const periodRows = (await client.query(`SELECT id, unit_id, code FROM periods`)).rows;
    const periodId = new Map(periodRows.map((r) => [`${r.unit_id}|${r.code}`, r.id]));
    const pid = (unit: string, code: string) => periodId.get(`${unitId.get(unit)}|${code}`);

    const g = ds.grades;
    const gr = await client.query(
      `INSERT INTO grades (student_code, unit_id, class_id, subject_id, period_id, grade_value, grade_scale, school_year)
       SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::uuid[], $4::uuid[], $5::uuid[], $6::numeric[], $7::numeric[], $8::text[])
       ON CONFLICT ON CONSTRAINT grades_natural_key DO UPDATE SET grade_value = EXCLUDED.grade_value, grade_scale = EXCLUDED.grade_scale`,
      [
        g.map((x) => x.student), g.map((x) => unitId.get(x.unit)), g.map((x) => classId(x.unit, x.className)),
        g.map((x) => subjectId.get(x.subject)), g.map((x) => pid(x.unit, x.period)),
        g.map((x) => x.value), g.map((x) => x.scale), g.map(() => ds.params.anneeScolaire),
      ]
    );
    counts.grades = gr.rowCount ?? 0;
    const a = ds.averages;
    const ar = await client.query(
      `INSERT INTO student_averages (student_code, unit_id, class_id, subject_id, period_id, average_value, pass_threshold, school_year, average_kind)
       SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::uuid[], $4::uuid[], $5::uuid[], $6::numeric[], $7::numeric[], $8::text[], $9::text[])
       ON CONFLICT ON CONSTRAINT student_averages_natural_key DO UPDATE SET average_value = EXCLUDED.average_value, pass_threshold = EXCLUDED.pass_threshold`,
      [
        a.map((x) => x.student), a.map((x) => unitId.get(x.unit)), a.map((x) => classId(x.unit, x.className)),
        a.map((x) => (x.subject ? subjectId.get(x.subject) : null)), a.map((x) => pid(x.unit, x.period)),
        a.map((x) => x.value), a.map((x) => x.threshold), a.map(() => ds.params.anneeScolaire), a.map((x) => x.kind),
      ]
    );
    counts.moyennes = ar.rowCount ?? 0;
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
  return counts;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const num = (k: string, d: number) => (typeof o[k] === "string" ? Number(o[k]) : d);
  const params: Partial<Params> = {
    classesParNiveau: num("classes-par-niveau", DEFAUTS.classesParNiveau),
    elevesParClasse: num("eleves-par-classe", DEFAUTS.elevesParClasse),
    graine: typeof o["graine"] === "string" ? (o["graine"] as string) : DEFAUTS.graine,
  };
  const ds = generate(params);
  const resume = {
    unites: ds.units.length, classes: ds.classes.length,
    eleves: new Set(ds.enrollments.map((e) => e.student)).size,
    notes: ds.grades.length, moyennes: ds.averages.length, affectations: ds.assignments.length, evaluations: ds.evals.length,
  };
  if (typeof o["sortie"] === "string") {
    mkdirSync(o["sortie"], { recursive: true });
    // Un classeur .xlsx par unite : le canevas arrive de chaque directeur separement.
    // Dossier vide a chaque execution : un canevas d'une unite renommee/retiree ne doit pas survivre.
    rmSync(join(o["sortie"], "affectations"), { recursive: true, force: true });
    rmSync(join(o["sortie"], "affectations.csv"), { force: true });
    mkdirSync(join(o["sortie"], "affectations"), { recursive: true });
    for (const u of ds.units)
      writeFileSync(join(o["sortie"], "affectations", `${u.code}.xlsx`), await classeurUnite(ds.assignments.filter((a) => a.unit === u.code)));
    // Classeurs RECONSTRUITS (structure abimee, valeurs collees, hors zone validee, refaits a la main,
    // un par motif de quarantaine) : dossier a part, vide a chaque execution, avec un index.
    rmSync(join(o["sortie"], "affectations-reconstruits"), { recursive: true, force: true });
    mkdirSync(join(o["sortie"], "affectations-reconstruits"), { recursive: true });
    const rec = await fichiersReconstruits(ds.assignments);
    for (const f of rec) writeFileSync(join(o["sortie"], "affectations-reconstruits", f.fichier), f.contenu);
    writeFileSync(
      join(o["sortie"], "affectations-reconstruits", "index.json"),
      JSON.stringify(rec.map((f) => ({ fichier: f.fichier, cas: f.cas, motif_vise: f.motifVise, description: f.description })), null, 2),
      "utf8"
    );
    // Referentiel officiel des enseignants (FICTIF, format provisoire) : l'import ne cree jamais d'enseignant.
    writeFileSync(join(o["sortie"], "referentiel-enseignants.csv"), referentielCsv(ds.teachers), "utf8");
    writeFileSync(join(o["sortie"], "cas-limites.json"), JSON.stringify(ds.casLimites, null, 2), "utf8");
    writeFileSync(join(o["sortie"], "inscriptions.json"), JSON.stringify(ds.enrollments, null, 2), "utf8");
    writeFileSync(join(o["sortie"], "observations-demo.json"), JSON.stringify(OBSERVATIONS_DEMO, null, 2), "utf8");
    if (o["evaluations"]) writeFileSync(join(o["sortie"], "evaluations.json"), JSON.stringify(ds.evals), "utf8");
  }
  let ecrites: Record<string, number> | null = null;
  if (!o["sans-base"]) {
    const url = process.env.DEV_DATABASE_URL;
    if (!url) throw new Error("DEV_DATABASE_URL manquant");
    garde(url);
    const client = new Client({ connectionString: url });
    await client.connect();
    try { ecrites = await ecrire(ds, client); } finally { await client.end(); }
  }
  console.log(JSON.stringify({ params: ds.params, genere: resume, ecrit_en_base: ecrites ?? "non (--sans-base)", cas_limites: ds.casLimites.length }, null, 2));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
