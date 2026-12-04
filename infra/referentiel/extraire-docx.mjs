// Extrait le referentiel d'observation (docx de la direction generale, transmis le 01/12/2026) en DONNEES :
// docs/referentiel/referentiel-gdgsr-v1.json. Les descripteurs, definitions, modes de mesure et illustrations sont lus
// DANS LE DOCUMENT (jamais recopies a la main) ; seules les regles de calcul (sections 10 et 11) sont ecrites ici, une fois,
// avec leur renvoi de section, et un test les compare au document.
//   node infra/referentiel/extraire-docx.mjs [docx] [sortie.json]
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";

const docx = process.argv[2] ?? "docs/referentiel/R_f_rentiel_de_m_tier_denseignement_GDGSR_1.docx.docx";
const sortie = process.argv[3] ?? "docs/referentiel/referentiel-gdgsr-v1.json";
const octets = readFileSync(docx);
const xml = strFromU8(unzipSync(new Uint8Array(octets), { filter: (f) => f.name === "word/document.xml" })["word/document.xml"]);

const decoder = (t) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const texte = (bloc) => decoder([...bloc.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("")).replace(/\s+/g, " ").trim();

// blocs de premier niveau, dans l'ordre : tableaux (lignes -> cellules) et paragraphes
const blocs = [];
for (const m of xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>/g)) {
  if (m[0].startsWith("<w:tbl>")) {
    const lignes = [...m[0].matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((tr) =>
      [...tr[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((tc) => texte(tc[0]))
    );
    blocs.push({ t: "tbl", lignes });
  } else {
    const t = texte(m[0]);
    if (t) blocs.push({ t: "p", texte: t });
  }
}

const debut = blocs.findIndex((b) => b.t === "p" && b.texte === "9. Indicateurs et descripteurs");
const fin = blocs.findIndex((b) => b.t === "p" && b.texte === "10. Calcul du score final");
if (debut < 0 || fin < 0) throw new Error("sections 9 et 10 introuvables : le document a change de structure");

const domaines = [];
const indicateurs = [];
let dom = null;
let ind = null;
let enIllustrations = false;
for (const b of blocs.slice(debut + 1, fin)) {
  if (b.t === "p") {
    let m;
    if ((m = /^(D\d)\. (.+) \((\d+) %\)$/.exec(b.texte))) {
      dom = { code: m[1], libelle: m[2], poids: Number(m[3]), position: domaines.length + 1 };
      domaines.push(dom);
      ind = null;
    } else if ((m = /^(I\d+)\. (.+) – poids (\d+)( – indicateur critique)?$/.exec(b.texte))) {
      if (!dom) throw new Error("indicateur avant domaine : " + b.texte);
      ind = { code: m[1], domaine: dom.code, libelle: m[2], poids: Number(m[3]), critique: Boolean(m[4]), definition: null, mode_mesure: null, position: indicateurs.length + 1, descripteurs: {}, illustrations: {} };
      indicateurs.push(ind);
      enIllustrations = false;
    } else if (ind && (m = /^Définition : (.+)$/.exec(b.texte))) ind.definition = m[1];
    else if (ind && (m = /^Mode de mesure : (.+)$/.exec(b.texte))) ind.mode_mesure = m[1];
    else if (ind && b.texte === "Illustrations disciplinaires :") enIllustrations = true;
    else if (ind && enIllustrations && (m = /^(Français|Arabe|Mathématiques) : (.+)$/.exec(b.texte))) {
      ind.illustrations[{ Français: "francais", Arabe: "arabe", Mathématiques: "mathematiques" }[m[1]]] = m[2];
    } else if (!dom && b.texte.startsWith("Pour chaque indicateur sont précisés")) {
      /* introduction de la section 9, avant le premier domaine */
    } else throw new Error("paragraphe inattendu dans la section 9 : " + b.texte);
  } else if (ind) {
    for (const [c1, c2] of b.lignes) {
      const m = /^([1-4]) – (Novice|Professionnel|Expert|Innovant)$/.exec(c1);
      if (m) ind.descripteurs[m[1]] = c2;
    }
  }
}
for (const i of indicateurs) {
  for (const n of ["1", "2", "3", "4"]) if (!i.descripteurs[n]) throw new Error(`${i.code} : descripteur du niveau ${n} absent`);
  for (const d of ["francais", "arabe", "mathematiques"]) if (!i.illustrations[d]) throw new Error(`${i.code} : illustration ${d} absente`);
  if (!i.definition || !i.mode_mesure) throw new Error(`${i.code} : definition ou mode de mesure absent`);
}

// REGLES (sections 7, 10 et 11) : ecrites ici une seule fois ; chaque condition est une DONNEE lue par le moteur.
const referentiel = {
  version: {
    code: "GDGSR-2026-12-01",
    libelle: "Référentiel de mesure de la performance professionnelle des enseignants – GDGSR",
    date_effet: null,
    source: "Référentiel de métier d'enseignement GDGSR, transmis par la direction générale le 01/12/2026",
    document_sha256: createHash("sha256").update(octets).digest("hex"),
  },
  niveaux: [
    { niveau: 1, libelle: "Novice", points: 1, seuil_exigence: false },
    { niveau: 2, libelle: "Professionnel", points: 2, seuil_exigence: true },
    { niveau: 3, libelle: "Expert", points: 3, seuil_exigence: false },
    { niveau: 4, libelle: "Innovant", points: 4, seuil_exigence: false },
  ],
  domaines,
  indicateurs,
  // section 11, etape 2 : score minimum + conditions complementaires, en cascade vers la classe inferieure
  classes: [
    { code: "A", libelle: "Performance remarquable", score_min: 85, niveau_min: 3, max_niveau1_non_critiques: null, position: 1 },
    { code: "B", libelle: "Performance confirmée", score_min: 70, niveau_min: 2, max_niveau1_non_critiques: null, position: 2 },
    { code: "C", libelle: "Performance conforme", score_min: 50, niveau_min: null, max_niveau1_non_critiques: 2, position: 3 },
    { code: "D", libelle: "Performance à développer", score_min: 0, niveau_min: null, max_niveau1_non_critiques: null, position: 4 },
  ],
  parametres: {
    max_no: 2, // section 10
    critique_niveau1_bloquant: true, // section 11, etape 1
    nb_niveau1_bloquant: 3, // section 11, etape 1
    decimales: 1, // section 10
    observations_annuelles_minimum: null, // NON ARBITRE : 2 (section 10) ou 3 (section 12)
  },
};

writeFileSync(sortie, JSON.stringify(referentiel, null, 2) + "\n", "utf8");
console.log(`${domaines.length} domaines, ${indicateurs.length} indicateurs -> ${sortie}`);
