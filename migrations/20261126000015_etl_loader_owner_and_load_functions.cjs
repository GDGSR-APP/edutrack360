/*
 * Structure de chargement (Phase 7), construite AVANT le role de lecture
 * source (independante de lui - docs/phase7/dossier-role-lecture-
 * production.md). etl_loader_role n'a et n'aura JAMAIS de GRANT table
 * direct (migration 13) : il appelle exclusivement les fonctions
 * SECURITY DEFINER ci-dessous, possedees par etl_loader_owner (BYPASSRLS,
 * infra/bootstrap-roles.sql) - meme necessite mecanique que
 * auth_bootstrap_owner/grants_admin_owner. Voir
 * docs/architecture/adr-0003-structure-de-chargement-etl.md.
 *
 * Quarantaine (lignes sans unite mappable) : source_unit_mappings associe
 * un code d'unite SOURCE a un units.id interne. Si load_grade/
 * load_student_average ne trouvent pas de correspondance, la ligne part
 * dans load_quarantine au lieu d'echouer ou d'etre silencieusement
 * perdue - AUCUNE colonne n'y reprend le contenu brut de la source (pas
 * de jsonb de la ligne), seulement des colonnes typees, et JAMAIS
 * code_massar : seul student_code (le code opaque, deja pseudonymise par
 * le moment ou cette fonction est appelee) y figure. C'est l'invariant
 * central de A5 (docs/phase0/controles-en-attente.md jusqu'a ce que le
 * test de balayage existe).
 *
 * Niveau/matiere/periode : referentiels petits et controles (seeds), pas
 * variables comme les 18 unites - une absence de code la est un probleme
 * de configuration a corriger bruyamment (RAISE EXCEPTION), pas une
 * donnee a mettre en quarantaine ligne par ligne.
 *
 * Reconciliation (recharge complete, decision du directeur de projet,
 * 2026-11-26) : load_grade/load_student_average font un UPSERT sur la
 * cle naturelle (migration 14) et marquent loaded_in_run_id ; a la fin du
 * run, finish_school_year_reload supprime toute ligne de l'annee scolaire
 * dont loaded_in_run_id ne correspond pas au run courant (absente de la
 * source a ce passage).
 */

exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE source_unit_mappings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      source_unit_code text UNIQUE NOT NULL,
      unit_id uuid NOT NULL REFERENCES units(id),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE source_unit_mappings ENABLE ROW LEVEL SECURITY;
    ALTER TABLE source_unit_mappings FORCE ROW LEVEL SECURITY;

    CREATE TABLE load_quarantine (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      run_id uuid REFERENCES etl_load_runs(id),
      reason text NOT NULL,
      source_unit_code text,
      student_code uuid,
      subject_code text,
      period_code text,
      quarantined_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE load_quarantine ENABLE ROW LEVEL SECURITY;
    ALTER TABLE load_quarantine FORCE ROW LEVEL SECURITY;

    CREATE FUNCTION start_school_year_reload(p_school_year text)
    RETURNS uuid
    LANGUAGE sql
    SECURITY DEFINER
    SET search_path = ''
    AS $$
      INSERT INTO public.etl_load_runs (scope, started_at, status)
      VALUES (p_school_year, now(), 'running')
      RETURNING id;
    $$;

    CREATE FUNCTION load_grade(
      p_run_id uuid,
      p_school_year text,
      p_source_unit_code text,
      p_level_code text,
      p_class_name text,
      p_student_code uuid,
      p_subject_code text,
      p_period_code text,
      p_grade_value numeric,
      p_grade_scale numeric,
      p_source_row_version text,
      p_source_updated_at timestamptz
    )
    RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = ''
    AS $$
    DECLARE
      v_unit_id uuid;
      v_level_id uuid;
      v_subject_id uuid;
      v_period_id uuid;
      v_class_id uuid;
    BEGIN
      SELECT unit_id INTO v_unit_id FROM public.source_unit_mappings
        WHERE source_unit_code = p_source_unit_code;
      IF v_unit_id IS NULL THEN
        INSERT INTO public.load_quarantine
          (run_id, reason, source_unit_code, student_code, subject_code, period_code)
        VALUES
          (p_run_id, 'unit_not_mappable', p_source_unit_code, p_student_code, p_subject_code, p_period_code);
        RETURN;
      END IF;

      SELECT id INTO v_level_id FROM public.levels WHERE code = p_level_code;
      IF v_level_id IS NULL THEN
        RAISE EXCEPTION 'niveau inconnu dans le referentiel : %', p_level_code;
      END IF;

      SELECT id INTO v_subject_id FROM public.subjects WHERE code = p_subject_code;
      IF v_subject_id IS NULL THEN
        RAISE EXCEPTION 'matiere inconnue dans le referentiel : %', p_subject_code;
      END IF;

      SELECT id INTO v_period_id FROM public.periods
        WHERE unit_id = v_unit_id AND code = p_period_code;
      IF v_period_id IS NULL THEN
        RAISE EXCEPTION 'periode inconnue pour cette unite : %', p_period_code;
      END IF;

      SELECT id INTO v_class_id FROM public.classes
        WHERE unit_id = v_unit_id AND level_id = v_level_id AND name = p_class_name;
      IF v_class_id IS NULL THEN
        INSERT INTO public.classes (unit_id, level_id, name)
        VALUES (v_unit_id, v_level_id, p_class_name)
        RETURNING id INTO v_class_id;
      END IF;

      INSERT INTO public.grades
        (student_code, unit_id, class_id, subject_id, period_id, grade_value, grade_scale,
         source_row_version, source_updated_at, school_year, loaded_in_run_id)
      VALUES
        (p_student_code, v_unit_id, v_class_id, v_subject_id, v_period_id, p_grade_value, p_grade_scale,
         p_source_row_version, p_source_updated_at, p_school_year, p_run_id)
      ON CONFLICT (student_code, class_id, subject_id, period_id, school_year)
      DO UPDATE SET
        grade_value = EXCLUDED.grade_value,
        grade_scale = EXCLUDED.grade_scale,
        source_row_version = EXCLUDED.source_row_version,
        source_updated_at = EXCLUDED.source_updated_at,
        loaded_in_run_id = EXCLUDED.loaded_in_run_id;
    END;
    $$;

    CREATE FUNCTION load_student_average(
      p_run_id uuid,
      p_school_year text,
      p_source_unit_code text,
      p_level_code text,
      p_class_name text,
      p_student_code uuid,
      p_subject_code text,
      p_period_code text,
      p_average_value numeric,
      p_pass_threshold numeric
    )
    RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = ''
    AS $$
    DECLARE
      v_unit_id uuid;
      v_level_id uuid;
      v_subject_id uuid;
      v_period_id uuid;
      v_class_id uuid;
    BEGIN
      SELECT unit_id INTO v_unit_id FROM public.source_unit_mappings
        WHERE source_unit_code = p_source_unit_code;
      IF v_unit_id IS NULL THEN
        INSERT INTO public.load_quarantine
          (run_id, reason, source_unit_code, student_code, subject_code, period_code)
        VALUES
          (p_run_id, 'unit_not_mappable', p_source_unit_code, p_student_code, p_subject_code, p_period_code);
        RETURN;
      END IF;

      SELECT id INTO v_level_id FROM public.levels WHERE code = p_level_code;
      IF v_level_id IS NULL THEN
        RAISE EXCEPTION 'niveau inconnu dans le referentiel : %', p_level_code;
      END IF;

      SELECT id INTO v_subject_id FROM public.subjects WHERE code = p_subject_code;
      IF v_subject_id IS NULL THEN
        RAISE EXCEPTION 'matiere inconnue dans le referentiel : %', p_subject_code;
      END IF;

      SELECT id INTO v_period_id FROM public.periods
        WHERE unit_id = v_unit_id AND code = p_period_code;
      IF v_period_id IS NULL THEN
        RAISE EXCEPTION 'periode inconnue pour cette unite : %', p_period_code;
      END IF;

      SELECT id INTO v_class_id FROM public.classes
        WHERE unit_id = v_unit_id AND level_id = v_level_id AND name = p_class_name;
      IF v_class_id IS NULL THEN
        INSERT INTO public.classes (unit_id, level_id, name)
        VALUES (v_unit_id, v_level_id, p_class_name)
        RETURNING id INTO v_class_id;
      END IF;

      INSERT INTO public.student_averages
        (student_code, unit_id, class_id, subject_id, period_id, average_value, pass_threshold,
         school_year, loaded_in_run_id)
      VALUES
        (p_student_code, v_unit_id, v_class_id, v_subject_id, v_period_id, p_average_value, p_pass_threshold,
         p_school_year, p_run_id)
      ON CONFLICT (student_code, class_id, subject_id, period_id, school_year)
      DO UPDATE SET
        average_value = EXCLUDED.average_value,
        pass_threshold = EXCLUDED.pass_threshold,
        loaded_in_run_id = EXCLUDED.loaded_in_run_id;
    END;
    $$;

    CREATE FUNCTION finish_school_year_reload(p_run_id uuid)
    RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = ''
    AS $$
    DECLARE
      v_school_year text;
      v_rows_loaded integer;
    BEGIN
      SELECT scope INTO v_school_year FROM public.etl_load_runs WHERE id = p_run_id;
      IF v_school_year IS NULL THEN
        RAISE EXCEPTION 'run de rechargement inconnu : %', p_run_id;
      END IF;

      DELETE FROM public.grades
        WHERE school_year = v_school_year AND loaded_in_run_id IS DISTINCT FROM p_run_id;
      DELETE FROM public.student_averages
        WHERE school_year = v_school_year AND loaded_in_run_id IS DISTINCT FROM p_run_id;

      SELECT count(*) INTO v_rows_loaded FROM public.grades WHERE loaded_in_run_id = p_run_id;

      UPDATE public.etl_load_runs
      SET finished_at = now(), status = 'success', rows_loaded = v_rows_loaded
      WHERE id = p_run_id;
    END;
    $$;

    CREATE FUNCTION list_quarantine(p_run_id uuid DEFAULT NULL)
    RETURNS TABLE(
      id uuid, run_id uuid, reason text, source_unit_code text,
      student_code uuid, subject_code text, period_code text, quarantined_at timestamptz
    )
    LANGUAGE sql
    SECURITY DEFINER
    SET search_path = ''
    AS $$
      SELECT id, run_id, reason, source_unit_code, student_code, subject_code, period_code, quarantined_at
      FROM public.load_quarantine
      WHERE p_run_id IS NULL OR run_id = p_run_id;
    $$;

    ALTER TABLE source_unit_mappings OWNER TO etl_loader_owner;
    ALTER TABLE load_quarantine OWNER TO etl_loader_owner;
    ALTER FUNCTION start_school_year_reload(text) OWNER TO etl_loader_owner;
    ALTER FUNCTION load_grade(uuid, text, text, text, text, uuid, text, text, numeric, numeric, text, timestamptz) OWNER TO etl_loader_owner;
    ALTER FUNCTION load_student_average(uuid, text, text, text, text, uuid, text, text, numeric, numeric) OWNER TO etl_loader_owner;
    ALTER FUNCTION finish_school_year_reload(uuid) OWNER TO etl_loader_owner;
    ALTER FUNCTION list_quarantine(uuid) OWNER TO etl_loader_owner;

    GRANT SELECT ON units, levels, subjects, periods TO etl_loader_owner;
    GRANT SELECT, INSERT ON classes TO etl_loader_owner;
    GRANT SELECT, INSERT, UPDATE, DELETE ON grades, student_averages TO etl_loader_owner;
    GRANT SELECT, INSERT, UPDATE ON etl_load_runs TO etl_loader_owner;

    REVOKE ALL ON FUNCTION start_school_year_reload(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION load_grade(uuid, text, text, text, text, uuid, text, text, numeric, numeric, text, timestamptz) FROM PUBLIC;
    REVOKE ALL ON FUNCTION load_student_average(uuid, text, text, text, text, uuid, text, text, numeric, numeric) FROM PUBLIC;
    REVOKE ALL ON FUNCTION finish_school_year_reload(uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION list_quarantine(uuid) FROM PUBLIC;

    GRANT EXECUTE ON FUNCTION start_school_year_reload(text) TO etl_loader_role;
    GRANT EXECUTE ON FUNCTION load_grade(uuid, text, text, text, text, uuid, text, text, numeric, numeric, text, timestamptz) TO etl_loader_role;
    GRANT EXECUTE ON FUNCTION load_student_average(uuid, text, text, text, text, uuid, text, text, numeric, numeric) TO etl_loader_role;
    GRANT EXECUTE ON FUNCTION finish_school_year_reload(uuid) TO etl_loader_role;
    GRANT EXECUTE ON FUNCTION list_quarantine(uuid) TO etl_loader_role;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    REVOKE SELECT, INSERT, UPDATE ON etl_load_runs FROM etl_loader_owner;
    REVOKE SELECT, INSERT, UPDATE, DELETE ON grades, student_averages FROM etl_loader_owner;
    REVOKE SELECT, INSERT ON classes FROM etl_loader_owner;
    REVOKE SELECT ON units, levels, subjects, periods FROM etl_loader_owner;

    DROP FUNCTION IF EXISTS list_quarantine(uuid);
    DROP FUNCTION IF EXISTS finish_school_year_reload(uuid);
    DROP FUNCTION IF EXISTS load_student_average(uuid, text, text, text, text, uuid, text, text, numeric, numeric);
    DROP FUNCTION IF EXISTS load_grade(uuid, text, text, text, text, uuid, text, text, numeric, numeric, text, timestamptz);
    DROP FUNCTION IF EXISTS start_school_year_reload(text);
    DROP TABLE IF EXISTS load_quarantine;
    DROP TABLE IF EXISTS source_unit_mappings;
  `);
};
