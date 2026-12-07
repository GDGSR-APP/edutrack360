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

// MESURES (section 8, lexique) : definitions et options LUES dans le document ; le rattachement mesure -> indicateur et le
// type de saisie sont ecrits ici, une fois, d'apres la liste du directeur de projet (04/12/2026) et la ligne « Mode de mesure »
// de chaque indicateur. Grandeurs du « Mode de mesure » sans procedure de saisie : voir `lacunes` (jamais estimees).
const lexique = new Map();
for (const b of blocs) {
  if (b.t === "tbl" && b.lignes[0]?.[0] === "Grandeur mesurée") for (const [g, d] of b.lignes.slice(1)) lexique.set(g, d);
}
const lex = (g) => {
  const d = lexique.get(g);
  if (!d) throw new Error("lexique : grandeur absente : " + g);
  return d;
};
const etapes = [...lex("Étapes clés de la séance").matchAll(/\((\d)\) ([^,.]+?)(?=, \(\d\)|\.$)/g)].map((m) => ({ code: "E" + m[1], libelle: m[2].trim()[0].toUpperCase() + m[2].trim().slice(1) }));
if (etapes.length !== 5) throw new Error("lexique : 5 etapes cles attendues, trouve " + etapes.length);
const modalitesTexte = /Organisation de la classe : ([^.]+)\./.exec(lex("Modalité de travail"))?.[1];
const modalites = (modalitesTexte ?? "").split(",").map((x) => x.trim()).filter(Boolean).map((l) => ({ code: l.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(), libelle: l[0].toUpperCase() + l.slice(1) }));
if (modalites.length !== 4) throw new Error("lexique : 4 modalites attendues, trouve " + modalites.length);
const mesures = [
  { code: "temps_actif", libelle: "Temps d'apprentissage actif", type: "duree", indicateur: "I2", stockage: "colonne", grandeur: "Temps d'apprentissage actif" },
  { code: "temps_mort", libelle: "Temps mort", type: "duree", indicateur: "I2", stockage: "colonne", grandeur: "Temps mort" },
  // Cinq grandeurs requalifiees par le directeur de projet (04/12/2026) : un COMPTAGE n'est pas une estimation, et chacune sert un seuil.
  { code: "seance_terminee", libelle: "Séance menée à terme dans le temps imparti", type: "case", indicateur: "I2", stockage: "json", definition: "Oui si la séance a été menée à son terme dans le temps imparti. Niveau 1 d'I2 : « séance non terminée »." },
  { code: "etapes_cles", libelle: "Étapes clés observées", type: "liste", indicateur: "I1", stockage: "json", grandeur: "Étapes clés de la séance", options: etapes },
  { code: "objectif_annonce", libelle: "Objectif annoncé", type: "case", indicateur: "I3", stockage: "json", definition: "Oui si l'objectif de la séance est annoncé aux apprenants. Descripteurs des niveaux 1 (« objectif non annoncé ») et 2 d'I3." },
  { code: "reprises_consigne", libelle: "Reprises de la même consigne", type: "compteur", indicateur: "I3", stockage: "json", definition: "Nombre de fois où la même consigne est reprise. Niveau 1 d'I3 : « consigne reprise plus de 2 fois »." },
  { code: "reformulation", libelle: "Reformulation (apprenants interrogés / capables)", type: "ratio", indicateur: "I3", stockage: "json", grandeur: "Taux de reformulation", bornes: { interroges: [3, 5] } },
  { code: "erreurs_contenu", libelle: "Erreurs de contenu non corrigées", type: "compteur", indicateur: "I4", stockage: "json", grandeur: "Erreur de contenu" },
  { code: "modalites_travail", libelle: "Modalités de travail utilisées", type: "liste", indicateur: "I5", stockage: "json", grandeur: "Modalité de travail", options: modalites },
  { code: "supports_differents", libelle: "Supports différents utilisés", type: "compteur", indicateur: "I5", stockage: "json", definition: "Nombre de supports différents utilisés. Niveau 2 d'I5 : « 2 supports différents »." },
  { code: "differenciation", libelle: "Dispositifs de différenciation", type: "compteur", indicateur: "I6", stockage: "json", grandeur: "Dispositif de différenciation" },
  { code: "verifications", libelle: "Moments de vérification", type: "compteur", indicateur: "I7", stockage: "json", grandeur: "Moment de vérification" },
  { code: "reponses_recueillies", libelle: "Apprenants dont la réponse est recueillie", type: "ratio_effectif", indicateur: "I7", stockage: "json", definition: "Nombre d'apprenants dont la réponse est recueillie, rapporté à l'effectif présent. Niveau 2 d'I7 : « au moins 50 % »." },
  { code: "autoevaluation_pairs", libelle: "Autoévaluation ou évaluation par les pairs", type: "case", indicateur: "I7", stockage: "json", definition: "Oui si l'autoévaluation ou l'évaluation par les pairs est pratiquée. Condition du niveau 4 d'I7." },
  { code: "retroactions", libelle: "Rétroactions spécifiques", type: "compteur", indicateur: "I8", stockage: "json", grandeur: "Rétroaction spécifique" },
  { code: "ajustements", libelle: "Ajustements", type: "compteur", indicateur: "I9", stockage: "json", grandeur: "Ajustement" },
  { code: "questions_haut_niveau", libelle: "Questions de haut niveau", type: "compteur", indicateur: "I10", stockage: "json", grandeur: "Question de haut niveau" },
  // AJOUT A CONFIRMER : « part des questions de haut niveau » (I10) exige le total des questions, que le lexique ne definit pas.
  { code: "questions_total", libelle: "Questions posées (total)", type: "compteur", indicateur: "I10", stockage: "json", grandeur: null, a_confirmer: "denominateur de « part des questions de haut niveau » (I10) ; absent du lexique" },
  { code: "participation", libelle: "Apprenants ayant pris la parole au moins une fois", type: "ratio_effectif", indicateur: "I10", stockage: "json", grandeur: "Taux de participation" },
  // absente du lexique (section 8) : citee seulement par le « Mode de mesure » d'I11 ; a confirmer.
  { code: "interruptions_discipline", libelle: "Interruptions pour discipline", type: "compteur", indicateur: "I11", stockage: "json", grandeur: null, a_confirmer: "grandeur citée par le mode de mesure d'I11, absente du lexique (section 8)" },
  { code: "initiatives_spontanees", libelle: "Initiatives spontanées des apprenants", type: "case", indicateur: "I12", stockage: "json", definition: "Oui si des initiatives spontanées (questions, propositions, entraide) sont observées. Niveau 4 d'I12." },
  { code: "engagement", libelle: "Taux d'engagement (3 relevés : début, milieu, fin)", type: "releves", indicateur: "I12", stockage: "colonne", grandeur: "Taux d'engagement", nombre: 3 },
  { code: "tache_sortie", libelle: "Tâche de sortie (réussites sur effectif présent)", type: "ratio_effectif", indicateur: "I13", stockage: "colonne", grandeur: "Tâche de sortie" },
].map((m, i) => Object.fromEntries(Object.entries({ ...m, position: i + 1, definition: m.definition ?? (m.grandeur ? lex(m.grandeur) : null), grandeur: undefined }).filter(([, v]) => v !== null && v !== undefined)));
for (const m of mesures) if (!indicateurs.some((i) => i.code === m.indicateur)) throw new Error("mesure rattachee a un indicateur inconnu : " + m.code);
// Grandeurs du « Mode de mesure » SANS procedure de saisie ET qu'aucun seuil n'utilise (directeur, 04/12/2026) : jamais estimees.
const lacunes = [
  { indicateur: "I5", grandeur: "part des activités de recherche ou de production" },
  { indicateur: "I8", grandeur: "part des rétroactions suivies d'une reprise par l'apprenant" },
];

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
  mesures,
  lacunes_mesures: lacunes,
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
