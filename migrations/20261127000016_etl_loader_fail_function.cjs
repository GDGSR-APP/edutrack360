/*
 * Construit en ecrivant le job ETL lui-meme (Phase 7, hors production -
 * le job ne s'est jamais connecte a la source reelle, voir
 * docs/phase7/notes-phase7.md). La structure de chargement (migration
 * 15) savait demarrer un run (start_school_year_reload) et le cloturer
 * en succes (finish_school_year_reload), mais n'avait aucun moyen
 * explicite de le marquer EN ECHEC - le seul etat "pas success" possible
 * etait "reste a running pour toujours" (connexion perdue avant d'avoir
 * pu faire quoi que ce soit). C'est deja sans danger pour la fraicheur
 * (v_latest_successful_etl_run ne filtre que status='success'), mais une
 * erreur RATTRAPEE par le job (pas une perte de connexion totale) doit
 * pouvoir le dire explicitement, pour l'operateur.
 *
 * fail_school_year_reload ne touche JAMAIS grades/student_averages - le
 * job appelle cette fonction APRES avoir fait ROLLBACK de la transaction
 * de chargement (sur la MEME connexion, repassee en autocommit), jamais
 * a l'interieur de cette transaction (sinon le ROLLBACK annulerait aussi
 * cette mise a jour).
 */

exports.up = (pgm) => {
  pgm.sql(`
    CREATE FUNCTION fail_school_year_reload(p_run_id uuid)
    RETURNS void
    LANGUAGE sql
    SECURITY DEFINER
    SET search_path = ''
    AS $$
      UPDATE public.etl_load_runs
      SET finished_at = now(), status = 'failed'
      WHERE id = p_run_id AND status = 'running';
    $$;

    ALTER FUNCTION fail_school_year_reload(uuid) OWNER TO etl_loader_owner;
    REVOKE ALL ON FUNCTION fail_school_year_reload(uuid) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION fail_school_year_reload(uuid) TO etl_loader_role;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP FUNCTION IF EXISTS fail_school_year_reload(uuid);
  `);
};
