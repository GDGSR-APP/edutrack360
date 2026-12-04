/*
 * REPARATION des droits EXECUTE des anciennes fonctions sur une base NEUVE (constatee le 04/12/2026 en reconstruisant la base
 * de test ; non visible sur les bases existantes, construites avant le correctif « sans heritage », commit 3ddf4d8).
 *
 * Cause : les migrations 10, 11, 12, 15, 16, 17 et 19 changent le proprietaire d'une fonction (ALTER FUNCTION ... OWNER TO *_owner)
 * PUIS font REVOKE ALL ... FROM PUBLIC / GRANT EXECUTE ... en tant qu'edutrack_schema_owner. Depuis qu'il est membre de ces roles
 * SANS HERITAGE, il n'est plus « proprietaire » de la fonction : PostgreSQL n'emet alors qu'un avertissement (« aucun privilege
 * n'a pu etre revoque ») et ne change rien. Resultat sur une base neuve : PUBLIC garde EXECUTE, le vrai destinataire ne l'a pas.
 * Les meta-tests l'ont detecte (ils echouaient sur la base neuve) ; la CI, qui construit une base neuve, aurait echoue de meme.
 *
 * Reparation : rejouer ces droits SOUS LE ROLE PROPRIETAIRE (SET LOCAL ROLE). Idempotente : sans effet sur une base deja correcte.
 * Les migrations deja appliquees ne sont pas reecrites. Cibles lues sur la base de dev, correcte.
 */
const CIBLES = [
  ["auth_bootstrap_owner", "find_or_create_user(text, text, text)", "app_role"],
  ["grants_admin_owner", "grant_unit_access(uuid, uuid, uuid)", "edutrack_schema_owner"],
  ["grants_admin_owner", "revoke_unit_access(uuid, uuid, uuid)", "edutrack_schema_owner"],
  ["grants_admin_owner", "list_user_unit_grants(uuid, uuid)", "edutrack_schema_owner"],
  ["roles_admin_owner", "grant_user_role(uuid, text, uuid)", "edutrack_schema_owner"],
  ["roles_admin_owner", "revoke_user_role(uuid, text, uuid)", "edutrack_schema_owner"],
  ["etl_loader_owner", "start_school_year_reload(text)", "etl_loader_role"],
  ["etl_loader_owner", "finish_school_year_reload(uuid)", "etl_loader_role"],
  ["etl_loader_owner", "fail_school_year_reload(uuid)", "etl_loader_role"],
  ["etl_loader_owner", "list_quarantine(uuid)", "etl_loader_role"],
  ["etl_loader_owner", "load_grade(uuid, text, text, text, text, uuid, text, text, numeric, numeric, text, timestamptz)", "etl_loader_role"],
  ["etl_loader_owner", "load_student_average(uuid, text, text, text, text, uuid, text, text, text, numeric, numeric)", "etl_loader_role"],
];

exports.up = (pgm) => {
  pgm.sql(
    CIBLES.map(
      ([owner, fn, dest]) => `SET LOCAL ROLE ${owner};
    REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION ${fn} TO ${dest};
    RESET ROLE;`
    ).join("\n    ")
  );
};

// Rien a defaire : revenir a un etat ou PUBLIC peut executer ces fonctions serait la regression.
exports.down = () => {};
