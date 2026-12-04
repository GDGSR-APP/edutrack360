/*
 * Decision du directeur de projet (2026-11-27), en reponse au point
 * ouvert signale en construisant le job ETL : moyennes_semestrielles_officielles
 * porte la moyenne GENERALE du semestre, toutes matieres confondues -
 * une moyenne d'eleve, pas une moyenne par matiere. Le conflit venait de
 * la conception de student_averages (subject_id NOT NULL), pas de la
 * source - rien a inventer du cote de la source.
 *
 * subject_id devient NULLABLE. Une colonne EXPLICITE, average_kind
 * ('subject' | 'general'), porte la nature de la ligne - jamais le NULL
 * seul, qui ne doit pas porter une information metier implicitement.
 * Contrainte VERIFIEE EN BASE (CHECK), pas dans le code applicatif ni
 * dans le job ETL : une moyenne 'subject' sans subject_id, ou une
 * moyenne 'general' avec subject_id, sont toutes deux refusees par
 * Postgres lui-meme - avant meme qu'un INSERT atteigne load_student_average.
 *
 * Cle naturelle (migration 14) passee a UNIQUE NULLS NOT DISTINCT
 * (PostgreSQL 15+) : sans ce changement, deux lignes 'general' pour le
 * meme (eleve, classe, periode, annee) - subject_id NULL dans les deux
 * cas - ne se seraient JAMAIS considerees en conflit (NULL <> NULL par
 * defaut dans une contrainte UNIQUE), cassant l'idempotence du
 * rechargement specifiquement pour les moyennes generales.
 *
 * v_student_averages expose desormais average_kind (ajoute en fin de
 * liste de colonnes, GRANT SELECT existant sur la vue entiere -
 * app_role le voit automatiquement, aucun nouveau GRANT requis) - sans
 * cela, un futur consommateur (Phase 8) qui agregerait student_averages
 * sans distinguer les deux natures compterait une moyenne de matiere ET
 * la moyenne generale ensemble, a tort.
 */

exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE student_averages ALTER COLUMN subject_id DROP NOT NULL;

    -- Table vide dans tout environnement a ce jour (aucune moyenne
    -- jamais chargee - confirme avant cette migration) : NOT NULL
    -- directe, aucune valeur par defaut a inventer pour des lignes qui
    -- n'existent pas.
    ALTER TABLE student_averages ADD COLUMN average_kind text NOT NULL;

    ALTER TABLE student_averages
      ADD CONSTRAINT student_averages_kind_matches_subject CHECK (
        (average_kind = 'subject' AND subject_id IS NOT NULL) OR
        (average_kind = 'general' AND subject_id IS NULL)
      );

    ALTER TABLE student_averages DROP CONSTRAINT student_averages_natural_key;
    ALTER TABLE student_averages
      ADD CONSTRAINT student_averages_natural_key
      UNIQUE NULLS NOT DISTINCT (student_code, class_id, subject_id, period_id, school_year);

    CREATE OR REPLACE VIEW v_student_averages AS
      SELECT id, student_code, unit_id, class_id, subject_id, period_id,
             average_value, pass_threshold, average_kind
      FROM student_averages;

    SET LOCAL ROLE etl_loader_owner;
    DROP FUNCTION load_student_average(uuid, text, text, text, text, uuid, text, text, numeric, numeric);
    RESET ROLE;

    CREATE FUNCTION load_student_average(
      p_run_id uuid,
      p_school_year text,
      p_source_unit_code text,
      p_level_code text,
      p_class_name text,
      p_student_code uuid,
      p_average_kind text,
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
      IF p_average_kind NOT IN ('subject', 'general') THEN
        RAISE EXCEPTION 'nature de moyenne inconnue : %', p_average_kind;
      END IF;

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

      IF p_average_kind = 'subject' THEN
        SELECT id INTO v_subject_id FROM public.subjects WHERE code = p_subject_code;
        IF v_subject_id IS NULL THEN
          RAISE EXCEPTION 'matiere inconnue dans le referentiel : %', p_subject_code;
        END IF;
      ELSE
        v_subject_id := NULL;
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
         average_kind, school_year, loaded_in_run_id)
      VALUES
        (p_student_code, v_unit_id, v_class_id, v_subject_id, v_period_id, p_average_value, p_pass_threshold,
         p_average_kind, p_school_year, p_run_id)
      ON CONFLICT (student_code, class_id, subject_id, period_id, school_year)
      DO UPDATE SET
        average_value = EXCLUDED.average_value,
        pass_threshold = EXCLUDED.pass_threshold,
        average_kind = EXCLUDED.average_kind,
        loaded_in_run_id = EXCLUDED.loaded_in_run_id;
    END;
    $$;

    ALTER FUNCTION load_student_average(uuid, text, text, text, text, uuid, text, text, text, numeric, numeric) OWNER TO etl_loader_owner;
    REVOKE ALL ON FUNCTION load_student_average(uuid, text, text, text, text, uuid, text, text, text, numeric, numeric) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION load_student_average(uuid, text, text, text, text, uuid, text, text, text, numeric, numeric) TO etl_loader_role;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    SET LOCAL ROLE etl_loader_owner;
    DROP FUNCTION load_student_average(uuid, text, text, text, text, uuid, text, text, text, numeric, numeric);
    RESET ROLE;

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

    ALTER FUNCTION load_student_average(uuid, text, text, text, text, uuid, text, text, numeric, numeric) OWNER TO etl_loader_owner;
    REVOKE ALL ON FUNCTION load_student_average(uuid, text, text, text, text, uuid, text, text, numeric, numeric) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION load_student_average(uuid, text, text, text, text, uuid, text, text, numeric, numeric) TO etl_loader_role;

    -- CREATE OR REPLACE VIEW ne peut pas RETIRER une colonne (seulement
    -- en ajouter a la fin) - trouvaille reelle (execution locale,
    -- erreur Postgres 42P16 "cannot drop columns from view"). DROP puis
    -- CREATE, pas CREATE OR REPLACE, pour revenir exactement a l'etat
    -- d'avant cette migration.
    DROP VIEW v_student_averages;
    CREATE VIEW v_student_averages AS
      SELECT id, student_code, unit_id, class_id, subject_id, period_id,
             average_value, pass_threshold
      FROM student_averages;
    GRANT SELECT ON v_student_averages TO app_role;

    ALTER TABLE student_averages DROP CONSTRAINT student_averages_natural_key;
    ALTER TABLE student_averages
      ADD CONSTRAINT student_averages_natural_key
      UNIQUE (student_code, class_id, subject_id, period_id, school_year);

    ALTER TABLE student_averages DROP CONSTRAINT student_averages_kind_matches_subject;
    ALTER TABLE student_averages DROP COLUMN average_kind;
    ALTER TABLE student_averages ALTER COLUMN subject_id SET NOT NULL;
  `);
};
