/*
 * Proprietaire UNIQUE des fonctions d'ecriture applicatives : app_functions_owner (infra/bootstrap-roles.sql).
 *
 * Consigne du directeur de projet (04/12/2026) : « Pas edutrack_schema_owner. C'est l'argument qui a fait creer
 * roles_admin_owner : une fonction SECURITY DEFINER qui lui appartient peut supprimer une table. Cree UN proprietaire pour
 * toutes les fonctions d'ecriture applicatives, pas un par module [...] Applique-le aussi aux fonctions d'import. »
 *
 * Ce que fait cette migration :
 *   1. transfere a app_functions_owner TOUTES les fonctions SECURITY DEFINER accordees a app_role
 *      (import, referentiel des enseignants, fin d'affectation, observations, lecture du referentiel d'observation) ;
 *   2. lui donne EXACTEMENT les droits de table que ces fonctions emploient (aucun DELETE, aucun TRUNCATE) ;
 *   3. remplace, table par table, les policies « TO edutrack_schema_owner » par des policies « TO app_functions_owner » :
 *      edutrack_schema_owner n'ecrit plus par ces voies (il garde sa propriete des tables, donc les migrations) ;
 *   4. lui donne EXECUTE sur les fonctions internes qu'elles appellent.
 * app_functions_owner n'a PAS BYPASSRLS : chaque acces passe par une policy explicite.
 * Invariants permanents : tests/deny/meta-definer-function-owner.test.js, tests/deny/meta-app-functions-owner-perimeter.test.js.
 */
const FONCTIONS = [
  "apply_assignment_import(jsonb, text, jsonb)",
  "preview_assignment_import(jsonb)",
  "load_teacher_referentiel(jsonb)",
  "set_teacher_end_date(text, date)",
  "resolve_import_unit(text)",
  "get_observation_referentiel(text)",
  "create_observation(uuid, uuid, uuid, text, text, date)",
  "save_observation(uuid, int, jsonb)",
  "submit_observation(uuid, int, jsonb)",
  "request_observation_reopening(uuid, text)",
  "decide_observation_reopening(uuid, boolean, text)",
  // SECURITY DEFINER internes (non accordees a app_role) : meme proprietaire, sinon droits croises entre deux proprietaires
  "analyze_assignment_import(jsonb)",
  "app_is_central_admin()",
];
// fonctions utilitaires (invoker, restent au schema owner) appelees par celles-ci : EXECUTE explicite, elles ne sont pas ouvertes a PUBLIC
const INTERNES = ["normalize_unit_label(text)", "import_is_blank(text)", "import_safe_date(text)"];
// app_is_central_admin() est aussi appelee par des vues, evaluees avec les droits du schema owner : il garde EXECUTE

// lecture : tables lues par les fonctions ; ecriture : verbes accordes. Rien d'autre.
const LECTURE = [
  "import_closed_values", "teachers", "units", "levels", "classes", "teacher_assignments", "user_roles", "import_unit_aliases",
  "observations", "observation_etats", "observation_evenements", "observation_referentiel_versions", "observation_niveaux", "observation_domaines",
  "observation_indicateurs", "observation_descripteurs", "observation_illustrations", "observation_mesures", "observation_mesure_options",
  "observation_classes", "observation_parametres",
];
const ECRITURE = {
  assignment_import_log: "INSERT",
  teacher_assignments: "INSERT, UPDATE",
  teachers: "INSERT, UPDATE",
  teacher_status_log: "INSERT",
  observations: "INSERT, UPDATE",
  observation_etats: "INSERT",
  observation_evenements: "INSERT",
};
// policies a deplacer : [table, nom, commande, clause]
const POLICIES = [
  ["assignment_import_log", "owner_append_only", "INSERT", "WITH CHECK (true)"],
  ["teacher_assignments", "owner_write", "INSERT", "WITH CHECK (true)"],
  ["teacher_assignments", "owner_write_update", "UPDATE", "USING (true) WITH CHECK (true)"],
  ["teacher_status_log", "owner_append_only", "INSERT", "WITH CHECK (true)"],
  ["import_unit_aliases", "resolver_read", "SELECT", "USING (true)"],
  ["observations", "observations_insert", "INSERT", "WITH CHECK (true)"],
  ["observations", "observations_update", "UPDATE", "USING (true) WITH CHECK (true)"],
  ["observation_etats", "etats_insert", "INSERT", "WITH CHECK (true)"],
  ["observation_evenements", "evenements_insert", "INSERT", "WITH CHECK (true)"],
];
const REPLACER = (vers) =>
  POLICIES.map(([t, n, cmd, clause]) => `DROP POLICY ${n} ON ${t};\n    CREATE POLICY ${n} ON ${t} FOR ${cmd} TO ${vers} ${clause};`).join("\n    ");

exports.up = (pgm) => {
  pgm.sql(`
    -- 1. droits de table (jamais DELETE ni TRUNCATE) : exactement ce que les fonctions emploient
    GRANT SELECT ON ${LECTURE.join(", ")} TO app_functions_owner;
    ${Object.entries(ECRITURE).map(([t, v]) => `GRANT ${v} ON ${t} TO app_functions_owner;`).join("\n    ")}
    -- 2. fonctions internes : EXECUTE explicite (elles ne sont pas ouvertes a PUBLIC)
    ${INTERNES.map((f) => `GRANT EXECUTE ON FUNCTION ${f} TO app_functions_owner;`).join("\n    ")}
    -- 3. policies : du schema owner vers le proprietaire des fonctions
    ${REPLACER("app_functions_owner")}
    -- la vue v_observations lit le journal avec les droits de son proprietaire (edutrack_schema_owner) : sa policy de lecture RESTE ;
    -- les fonctions (decide_observation_reopening, request_...) ont la leur
    CREATE POLICY evenements_select_fonctions ON observation_evenements FOR SELECT TO app_functions_owner USING (true);
    -- 4. propriete des fonctions
    ${FONCTIONS.map((f) => `ALTER FUNCTION ${f} OWNER TO app_functions_owner;`).join("\n    ")}
  `);
};

// DOWN : la propriete ne se « rend » pas. ALTER FUNCTION ... OWNER TO edutrack_schema_owner exigerait de pouvoir prendre ce role
// depuis app_functions_owner, ce qui n'existe pas et ne doit pas exister ; et edutrack_schema_owner ne peut ni modifier ni
// supprimer une fonction qui ne lui appartient plus (c'est le but). Le retour arriere supprime donc les fonctions transferees SOUS
// le role proprietaire, puis rend droits et policies. A enchainer avec les down de 21 et 19 ; un down de 22 seul laisse 19 et 21
// sans leurs fonctions (voulu, documente).
exports.down = (pgm) => {
  // ECHEC VOLONTAIRE (directeur de projet, 07/12/2026) : le retour arriere de 19 a 23 est la RESTAURATION DE LA SAUVEGARDE, pas les down.
  // Ce down supprimerait onze fonctions applicatives et laisserait 19 et 21 sans elles : une base cassee que l'on croirait ramenee en arriere.
  if (process.env.EDUTRACK_DOWN_22_DESTRUCTIF !== "oui-test-jetable") {
    throw new Error("down de la migration 22 REFUSE : il supprime les fonctions applicatives (import, observations) et ne rend pas la propriete. Retour arriere = restauration de la sauvegarde (docs/deploiement/migrations-module-a.md). Base de test jetable uniquement : EDUTRACK_DOWN_22_DESTRUCTIF=oui-test-jetable.");
  }
  pgm.sql(`
    SET LOCAL ROLE app_functions_owner;
    ${FONCTIONS.map((f) => `DROP FUNCTION IF EXISTS ${f};`).join("\n    ")}
    RESET ROLE;
    DROP POLICY evenements_select_fonctions ON observation_evenements;
    ${REPLACER("edutrack_schema_owner")}
    ${INTERNES.map((f) => `REVOKE EXECUTE ON FUNCTION ${f} FROM app_functions_owner;`).join("\n    ")}
    ${Object.entries(ECRITURE).map(([t, v]) => `REVOKE ${v} ON ${t} FROM app_functions_owner;`).join("\n    ")}
    REVOKE SELECT ON ${LECTURE.join(", ")} FROM app_functions_owner;
  `);
};
