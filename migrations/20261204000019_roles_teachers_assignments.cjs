/*
 * Etape 4 (module A) : import du canevas d'affectations enseignant-classe-discipline.
 * Decisions du directeur de projet (docs/phase0/controles-en-attente.md, 03-04/12/2026) :
 *  - ROLE distinct du PERIMETRE : table user_roles, jamais "droit sur les 13 unites" (un directeur a
 *    plusieurs unites sans etre administrateur). L'administrateur fonctionnel central a le role ET les 13 unites ;
 *  - REFERENTIEL des enseignants charge d'abord (option A) : l'import ne cree JAMAIS d'enseignant ;
 *    matricule absent => motif matricule_inconnu ;
 *  - TOUT OU RIEN : une seule ligne en quarantaine et rien n'est applique ;
 *  - regle 4 appliquee sans cas particulier : l'unite est resolue par resolve_import_unit (perimetre de l'appelant) ;
 *  - cle naturelle : matricule_enseignant + code_classe + discipline + annee_scolaire (mise a jour, jamais de doublon).
 *
 * Conventions suivies (migrations 7, 8, 9, 11, 12) : app_role n'a AUCUN grant de table (A1) - seulement des vues et des
 * fonctions SECURITY DEFINER a search_path vide ; SELECT par unite en policy distincte des policies d'ecriture
 * (une policy FOR ALL du proprietaire fuiterait par les vues, migration 8).
 *
 * ROLES : l'administration des roles (grant_user_role / revoke_user_role) appartient a roles_admin_owner
 * (docs/architecture/adr-0004-administration-des-roles.md), PAS a edutrack_schema_owner (qui peut supprimer
 * une table : une fonction SECURITY DEFINER qui lui appartiendrait s'executerait avec ce pouvoir) ni a
 * grants_admin_owner (BYPASSRLS, perimetre fige). roles_admin_owner n'a PAS BYPASSRLS : ses droits passent par
 * des policies explicites, restreintes a user_roles et role_audit_log.
 */

exports.up = (pgm) => {
  pgm.sql(`
    -- ------------------------------------------------------------------ valeurs fermees du canevas
    CREATE TABLE import_closed_values (
      kind text NOT NULL CHECK (kind IN ('annee_scolaire', 'discipline', 'niveau')),
      value text NOT NULL,
      cycle text CHECK (cycle IN ('PRIMAIRE', 'COLLEGE', 'LYCEE')),
      position int NOT NULL,
      PRIMARY KEY (kind, value),
      CONSTRAINT niveau_a_un_cycle CHECK ((kind = 'niveau') = (cycle IS NOT NULL))
    );
    INSERT INTO import_closed_values (kind, value, cycle, position) VALUES
      ('annee_scolaire', '2026-2027', NULL, 1),
      ('discipline', 'Francais', NULL, 1), ('discipline', 'Arabe', NULL, 2), ('discipline', 'Mathematiques', NULL, 3),
      ('niveau', '4AP', 'PRIMAIRE', 1), ('niveau', '5AP', 'PRIMAIRE', 2), ('niveau', '6AP', 'PRIMAIRE', 3),
      ('niveau', '1AC', 'COLLEGE', 4), ('niveau', '2AC', 'COLLEGE', 5), ('niveau', '3AC', 'COLLEGE', 6),
      ('niveau', 'TC', 'LYCEE', 7), ('niveau', '1BAC', 'LYCEE', 8), ('niveau', '2BAC', 'LYCEE', 9);

    -- ------------------------------------------------------------------ cycle des unites (explicite)
    -- Colonne peuplee EXPLICITEMENT pour les treize unites, jamais deduite d'une chaine de caracteres.
    -- Une unite creee plus tard sans cycle reste NULL : l'import le signale (cycle_unite_non_renseigne).
    ALTER TABLE units ADD COLUMN cycle text CHECK (cycle IN ('PRIMAIRE', 'COLLEGE', 'LYCEE'));
    UPDATE units SET cycle = v.cycle FROM (VALUES
      ('BENGUERIR-PRIMAIRE', 'PRIMAIRE'), ('BENGUERIR-COLLEGE', 'COLLEGE'), ('BENGUERIR-LYCEE', 'LYCEE'),
      ('SAFI-PRIMAIRE', 'PRIMAIRE'), ('SAFI-COLLEGE', 'COLLEGE'), ('SAFI-LYCEE', 'LYCEE'),
      ('YOUSSOUFIA-PRIMAIRE', 'PRIMAIRE'), ('YOUSSOUFIA-COLLEGE', 'COLLEGE'), ('YOUSSOUFIA-LYCEE', 'LYCEE'),
      ('KHOURIBGA-COLLEGE', 'COLLEGE'), ('KHOURIBGA-LYCEE', 'LYCEE'),
      ('EL_JADIDA-PRIMAIRE', 'PRIMAIRE'), ('LAAYOUNE-PRIMAIRE', 'PRIMAIRE')
    ) AS v(code, cycle) WHERE units.code = v.code;

    -- ------------------------------------------------------------------ roles
    CREATE TABLE user_roles (
      user_id uuid NOT NULL REFERENCES users(id),
      role text NOT NULL CHECK (role IN ('admin_fonctionnel_central')),
      granted_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, role)
    );
    ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
    ALTER TABLE user_roles FORCE ROW LEVEL SECURITY;
    -- lecture : soi-meme, ou roles_admin_owner (indispensable pour revoquer : DELETE exige de voir la ligne)
    CREATE POLICY roles_select ON user_roles FOR SELECT
      USING (user_id = app_current_user_id() OR current_user = 'roles_admin_owner');
    CREATE POLICY roles_admin_insert ON user_roles FOR INSERT TO roles_admin_owner WITH CHECK (true);
    CREATE POLICY roles_admin_delete ON user_roles FOR DELETE TO roles_admin_owner USING (true);

    CREATE TABLE role_audit_log (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      action text NOT NULL CHECK (action IN ('grant', 'revoke')),
      user_id uuid NOT NULL REFERENCES users(id),
      role text NOT NULL,
      performed_by uuid REFERENCES users(id),
      performed_by_role text NOT NULL DEFAULT session_user,
      performed_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE role_audit_log ENABLE ROW LEVEL SECURITY;
    ALTER TABLE role_audit_log FORCE ROW LEVEL SECURITY;
    -- append-only : INSERT seulement, aucune policy de lecture/modification/suppression
    CREATE POLICY owner_append_only ON role_audit_log FOR INSERT TO roles_admin_owner WITH CHECK (true);

    CREATE FUNCTION app_is_central_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
    AS $$
      SELECT EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = public.app_current_user_id() AND role = 'admin_fonctionnel_central'
      )
    $$;

    CREATE FUNCTION grant_user_role(p_user_id uuid, p_role text, p_performed_by uuid DEFAULT NULL) RETURNS void
    LANGUAGE sql SECURITY DEFINER SET search_path = ''
    AS $$
      INSERT INTO public.user_roles (user_id, role) VALUES (p_user_id, p_role) ON CONFLICT DO NOTHING;
      INSERT INTO public.role_audit_log (action, user_id, role, performed_by) VALUES ('grant', p_user_id, p_role, p_performed_by);
    $$;

    CREATE FUNCTION revoke_user_role(p_user_id uuid, p_role text, p_performed_by uuid DEFAULT NULL) RETURNS void
    LANGUAGE sql SECURITY DEFINER SET search_path = ''
    AS $$
      DELETE FROM public.user_roles WHERE user_id = p_user_id AND role = p_role;
      INSERT INTO public.role_audit_log (action, user_id, role, performed_by) VALUES ('revoke', p_user_id, p_role, p_performed_by);
    $$;

    -- ------------------------------------------------------------------ referentiel des enseignants
    -- Table GLOBALE (pas d'unit_id), comme units/levels/subjects : pas de RLS ; l'acces passe par v_teachers, qui
    -- filtre (administrateur central : tout ; autre : enseignants affectes dans son perimetre).
    CREATE TABLE teachers (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      matricule text NOT NULL,
      nom text NOT NULL,
      prenom text NOT NULL,
      emploi text,
      discipline text,
      code_discipline text,
      site text,
      cycle text,
      -- depart : un enseignant est DESACTIVE avec une date de fin, jamais supprime (decision du 04/12/2026) ;
      -- ses observations passees restent rattachees. NULL = en poste.
      date_fin date,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT teachers_matricule_not_blank CHECK (normalize_unit_label(matricule) IS NOT NULL)
    );
    CREATE UNIQUE INDEX teachers_matricule_key ON teachers (normalize_unit_label(matricule));

    CREATE FUNCTION teachers_never_deleted() RETURNS trigger LANGUAGE plpgsql SET search_path = ''
    AS $$ BEGIN
      RAISE EXCEPTION 'un enseignant n''est jamais supprime : le desactiver avec une date de fin (set_teacher_end_date)'
        USING ERRCODE = '23001';
    END $$;
    CREATE TRIGGER teachers_no_delete BEFORE DELETE ON teachers FOR EACH ROW EXECUTE FUNCTION teachers_never_deleted();
    CREATE TRIGGER teachers_no_truncate BEFORE TRUNCATE ON teachers FOR EACH STATEMENT EXECUTE FUNCTION teachers_never_deleted();

    CREATE TABLE teacher_status_log (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      teacher_id uuid NOT NULL REFERENCES teachers(id),
      date_fin_avant date,
      date_fin_apres date,
      performed_by uuid REFERENCES users(id),
      performed_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE teacher_status_log ENABLE ROW LEVEL SECURITY;
    ALTER TABLE teacher_status_log FORCE ROW LEVEL SECURITY;
    CREATE POLICY owner_append_only ON teacher_status_log FOR INSERT TO edutrack_schema_owner WITH CHECK (true);

    -- ------------------------------------------------------------------ journal des imports (append-only)
    CREATE TABLE assignment_import_log (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      performed_by uuid REFERENCES users(id),
      file_sha256 text,
      statut text NOT NULL CHECK (statut IN ('applique', 'refuse')),
      lignes int NOT NULL,
      creees int NOT NULL DEFAULT 0,
      mises_a_jour int NOT NULL DEFAULT 0,
      inchangees int NOT NULL DEFAULT 0,
      en_quarantaine int NOT NULL DEFAULT 0,
      meta jsonb NOT NULL DEFAULT '{}'::jsonb,
      performed_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE assignment_import_log ENABLE ROW LEVEL SECURITY;
    ALTER TABLE assignment_import_log FORCE ROW LEVEL SECURITY;
    CREATE POLICY owner_append_only ON assignment_import_log FOR INSERT TO edutrack_schema_owner WITH CHECK (true);

    -- ------------------------------------------------------------------ affectations
    CREATE TABLE teacher_assignments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      unit_id uuid NOT NULL REFERENCES units(id),
      teacher_id uuid NOT NULL REFERENCES teachers(id),
      class_id uuid NOT NULL REFERENCES classes(id),
      discipline text NOT NULL,
      school_year text NOT NULL,
      date_debut date NOT NULL,
      date_fin date,
      last_import_id uuid REFERENCES assignment_import_log(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT assignments_natural_key UNIQUE (teacher_id, class_id, discipline, school_year),
      CONSTRAINT assignments_dates_coherentes CHECK (date_fin IS NULL OR date_fin >= date_debut)
    );
    ALTER TABLE teacher_assignments ENABLE ROW LEVEL SECURITY;
    ALTER TABLE teacher_assignments FORCE ROW LEVEL SECURITY;
    CREATE POLICY unit_isolation_select ON teacher_assignments FOR SELECT
      USING (unit_id = ANY (app_current_unit_ids()));
    CREATE POLICY owner_write ON teacher_assignments FOR INSERT TO edutrack_schema_owner WITH CHECK (true);
    CREATE POLICY owner_write_update ON teacher_assignments FOR UPDATE TO edutrack_schema_owner USING (true) WITH CHECK (true);

    -- ------------------------------------------------------------------ vues (seul acces d'app_role)
    CREATE VIEW v_my_roles AS
      SELECT user_id, role, granted_at FROM user_roles WHERE user_id = app_current_user_id();

    CREATE VIEW v_teachers AS
      SELECT t.id, t.matricule, t.nom, t.prenom, t.emploi, t.discipline, t.code_discipline, t.site, t.cycle, t.date_fin
      FROM teachers t
      -- test de role INLINE : le droit EXECUTE d'une fonction est verifie pour l'appelant (app_role), pas pour le
      -- proprietaire de la vue ; inliner evite d'exposer app_is_central_admin(). Filtre explicite par identite
      -- (la policy SELECT du proprietaire de user_roles voit toutes les lignes).
      WHERE EXISTS (SELECT 1 FROM user_roles r
                     WHERE r.user_id = app_current_user_id() AND r.role = 'admin_fonctionnel_central')
         OR EXISTS (SELECT 1 FROM teacher_assignments a WHERE a.teacher_id = t.id);

    CREATE VIEW v_teacher_assignments AS
      SELECT id, unit_id, teacher_id, class_id, discipline, school_year, date_debut, date_fin
      FROM teacher_assignments;

    -- perimetre MINIMAL de roles_admin_owner : ces quatre droits de table, ses deux fonctions, rien d'autre
    ALTER FUNCTION grant_user_role(uuid, text, uuid) OWNER TO roles_admin_owner;
    ALTER FUNCTION revoke_user_role(uuid, text, uuid) OWNER TO roles_admin_owner;
    GRANT SELECT, INSERT, DELETE ON user_roles TO roles_admin_owner;
    GRANT INSERT ON role_audit_log TO roles_admin_owner;
    GRANT EXECUTE ON FUNCTION grant_user_role(uuid, text, uuid) TO edutrack_schema_owner;
    GRANT EXECUTE ON FUNCTION revoke_user_role(uuid, text, uuid) TO edutrack_schema_owner;

    GRANT SELECT ON v_my_roles, v_teachers, v_teacher_assignments TO app_role;
    REVOKE ALL ON FUNCTION grant_user_role(uuid, text, uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION revoke_user_role(uuid, text, uuid) FROM PUBLIC;
    REVOKE ALL ON FUNCTION app_is_central_admin() FROM PUBLIC;
  `);

  // ------------------------------------------------------------------ fonctions d'import
  pgm.sql(`
    CREATE FUNCTION import_is_blank(p text) RETURNS boolean
    LANGUAGE sql IMMUTABLE SET search_path = ''
    AS $$ SELECT public.normalize_unit_label(p) IS NULL $$;

    CREATE FUNCTION import_safe_date(p text) RETURNS date
    LANGUAGE plpgsql IMMUTABLE SET search_path = ''
    AS $$
    BEGIN
      IF p ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN p::date; END IF;
      RETURN NULL;
    EXCEPTION WHEN others THEN
      RETURN NULL;
    END;
    $$;

    /*
     * Analyse (sans ecriture) des lignes d'un import. Entree : tableau JSON, un objet par ligne de donnees :
     *   { ligne, annee, unite, matricule, nom, prenom, discipline, niveau, classe, date_debut, date_fin }
     * (dates ISO AAAA-MM-JJ quand elles ont pu etre lues, sinon le texte brut). Interne : n'est PAS accordee a app_role.
     * Le PERIMETRE est lu en premier : un contexte invalide donne la meme erreur pour toute ligne (pas de sonde).
     */
    CREATE FUNCTION analyze_assignment_import(p_rows jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      v_scope uuid[];
      v_result jsonb;
      v_disciplines text;
      v_annees text;
    BEGIN
      v_scope := public.app_current_unit_ids();
      IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
        RAISE EXCEPTION 'import invalide : tableau de lignes attendu' USING ERRCODE = '22023';
      END IF;
      IF jsonb_array_length(p_rows) > 20000 THEN
        RAISE EXCEPTION 'import trop volumineux (20000 lignes maximum)' USING ERRCODE = '54000';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) e WHERE coalesce(e->>'ligne', '') !~ '^[0-9]+$') THEN
        RAISE EXCEPTION 'import invalide : numero de ligne manquant' USING ERRCODE = '22023';
      END IF;
      SELECT string_agg(value, ', ' ORDER BY position) INTO v_disciplines FROM public.import_closed_values WHERE kind = 'discipline';
      SELECT string_agg(value, ', ' ORDER BY position) INTO v_annees FROM public.import_closed_values WHERE kind = 'annee_scolaire';

      WITH raw AS (
        SELECT (e->>'ligne')::int AS ligne,
               e->>'annee' AS annee, e->>'unite' AS unite, e->>'matricule' AS matricule,
               e->>'nom' AS nom, e->>'prenom' AS prenom,
               e->>'discipline' AS discipline, e->>'niveau' AS niveau, e->>'classe' AS classe,
               e->>'date_debut' AS debut_brut, e->>'date_fin' AS fin_brut,
               public.import_safe_date(e->>'date_debut') AS date_debut,
               public.import_safe_date(e->>'date_fin') AS date_fin
        FROM jsonb_array_elements(p_rows) e
      ),
      r AS (
        SELECT raw.*,
          (SELECT v.value FROM public.import_closed_values v
            WHERE v.kind = 'annee_scolaire' AND public.normalize_unit_label(v.value) = public.normalize_unit_label(raw.annee)) AS annee_c,
          (SELECT v.value FROM public.import_closed_values v
            WHERE v.kind = 'discipline' AND public.normalize_unit_label(v.value) = public.normalize_unit_label(raw.discipline)) AS disc_c,
          (SELECT v.value FROM public.import_closed_values v
            WHERE v.kind = 'niveau' AND public.normalize_unit_label(v.value) = public.normalize_unit_label(raw.niveau)) AS niveau_c,
          (SELECT v.cycle FROM public.import_closed_values v
            WHERE v.kind = 'niveau' AND public.normalize_unit_label(v.value) = public.normalize_unit_label(raw.niveau)) AS niveau_cycle,
          public.resolve_import_unit(raw.unite) AS unit_id,
          t.id AS teacher_id, t.nom AS ref_nom, t.prenom AS ref_prenom, t.date_fin AS ref_date_fin
        FROM raw
        LEFT JOIN public.teachers t
          ON public.normalize_unit_label(t.matricule) = public.normalize_unit_label(raw.matricule)
      ),
      r2 AS (
        SELECT r.*,
          (SELECT u.cycle FROM public.units u WHERE u.id = r.unit_id) AS unit_cycle,
          (SELECT c.id FROM public.classes c
            WHERE c.unit_id = r.unit_id
              AND public.normalize_unit_label(c.name) = public.normalize_unit_label(r.classe)
            ORDER BY c.id LIMIT 1) AS class_id
        FROM r
      ),
      r3 AS (
        SELECT r2.*,
          (SELECT l.code FROM public.classes c JOIN public.levels l ON l.id = c.level_id WHERE c.id = r2.class_id) AS class_level
        FROM r2
      ),
      dup AS (
        SELECT ligne, row_number() OVER w AS rn, first_value(ligne) OVER w AS premiere
        FROM r3
        WHERE teacher_id IS NOT NULL AND class_id IS NOT NULL AND disc_c IS NOT NULL AND annee_c IS NOT NULL
        WINDOW w AS (PARTITION BY teacher_id, class_id, disc_c, annee_c ORDER BY ligne)
      ),
      m AS (
        SELECT ligne, 'unite_inconnue' AS motif,
               'libellé d''unité non reconnu ou hors de votre périmètre : choisir une valeur dans la liste déroulante' AS detail
          FROM r3 WHERE unit_id IS NULL
        UNION ALL
        SELECT ligne, 'matricule_vide', 'matricule enseignant vide : renseigner le matricule'
          FROM r3 WHERE public.import_is_blank(matricule)
        UNION ALL
        SELECT ligne, 'matricule_inconnu', 'matricule absent du référentiel enseignants, faire mettre à jour le référentiel avant de relancer'
          FROM r3 WHERE NOT public.import_is_blank(matricule) AND teacher_id IS NULL
        UNION ALL
        SELECT ligne, 'discipline_non_reconnue', 'discipline non reconnue : choisir parmi ' || v_disciplines
          FROM r3 WHERE NOT public.import_is_blank(discipline) AND disc_c IS NULL
        UNION ALL
        SELECT ligne, 'annee_scolaire_inconnue', 'année scolaire non reconnue : seule ' || v_annees || ' est acceptée'
          FROM r3 WHERE NOT public.import_is_blank(annee) AND annee_c IS NULL
        UNION ALL
        SELECT ligne, 'niveau_non_reconnu', 'niveau non reconnu : choisir une valeur dans la liste déroulante'
          FROM r3 WHERE NOT public.import_is_blank(niveau) AND niveau_c IS NULL
        UNION ALL
        SELECT ligne, 'niveau_incoherent_avec_le_cycle',
               'le niveau ' || niveau_c || ' est incompatible avec le cycle de l''unité (' || unit_cycle || ') : attendu '
               || (SELECT string_agg(v.value, ', ' ORDER BY v.position) FROM public.import_closed_values v
                    WHERE v.kind = 'niveau' AND v.cycle = r3.unit_cycle)
          FROM r3 WHERE unit_id IS NOT NULL AND niveau_c IS NOT NULL AND unit_cycle IS NOT NULL AND niveau_cycle <> unit_cycle
        UNION ALL
        SELECT ligne, 'cycle_unite_non_renseigne',
               'le cycle de l''unité n''est pas renseigné côté administration : à corriger avant de relancer (ce n''est pas une erreur du fichier)'
          FROM r3 WHERE unit_id IS NOT NULL AND unit_cycle IS NULL
        UNION ALL
        SELECT ligne, 'niveau_incoherent_avec_la_classe',
               'le niveau saisi (' || niveau_c || ') ne correspond pas au niveau de la classe ' || classe || ' (' || class_level
               || ') : corriger le niveau ou le code de classe, aucun des deux n''est retenu à votre place'
          FROM r3 WHERE class_id IS NOT NULL AND niveau_c IS NOT NULL
                    AND public.normalize_unit_label(class_level) IS DISTINCT FROM public.normalize_unit_label(niveau_c)
        UNION ALL
        SELECT ligne, 'classe_inexistante', 'classe absente de l''unité : vérifier le code de la classe (exemple 6AP-A)'
          FROM r3 WHERE unit_id IS NOT NULL AND NOT public.import_is_blank(classe) AND class_id IS NULL
        UNION ALL
        SELECT ligne, 'dates_incoherentes',
               CASE WHEN (NOT public.import_is_blank(debut_brut) AND date_debut IS NULL)
                      OR (NOT public.import_is_blank(fin_brut) AND date_fin IS NULL)
                    THEN 'date illisible : saisir une vraie date (JJ/MM/AAAA)'
                    ELSE 'la date de fin est antérieure à la date de début' END
          FROM r3
          WHERE (NOT public.import_is_blank(debut_brut) AND date_debut IS NULL)
             OR (NOT public.import_is_blank(fin_brut) AND date_fin IS NULL)
             OR (date_debut IS NOT NULL AND date_fin IS NOT NULL AND date_fin < date_debut)
        UNION ALL
        SELECT ligne, 'ligne_incomplete',
               'colonnes à renseigner : ' || array_to_string(array_remove(ARRAY[
                 CASE WHEN public.import_is_blank(annee) THEN 'annee_scolaire' END,
                 CASE WHEN public.import_is_blank(discipline) THEN 'discipline' END,
                 CASE WHEN public.import_is_blank(niveau) THEN 'niveau' END,
                 CASE WHEN public.import_is_blank(classe) THEN 'code_classe' END,
                 CASE WHEN public.import_is_blank(debut_brut) THEN 'date_debut' END
               ], NULL), ', ')
          FROM r3
          WHERE public.import_is_blank(annee) OR public.import_is_blank(discipline) OR public.import_is_blank(niveau)
             OR public.import_is_blank(classe) OR public.import_is_blank(debut_brut)
        UNION ALL
        SELECT ligne, 'doublon_dans_le_fichier',
               'même clé que la ligne ' || premiere || ' (matricule + classe + discipline + année) : supprimer le doublon ou le corriger'
          FROM dup WHERE rn > 1
      ),
      avert AS (
        SELECT ligne, 'nom_different_du_referentiel' AS motif,
               'le nom ou le prénom diffère de celui du référentiel pour ce matricule : vérifier qu''il ne s''agit pas d''une faute de matricule' AS detail
          FROM r3
          WHERE teacher_id IS NOT NULL AND NOT public.import_is_blank(nom) AND NOT public.import_is_blank(prenom)
            AND (public.normalize_unit_label(nom) IS DISTINCT FROM public.normalize_unit_label(ref_nom)
              OR public.normalize_unit_label(prenom) IS DISTINCT FROM public.normalize_unit_label(ref_prenom))
        UNION ALL
        SELECT ligne, 'nom_non_renseigne',
               'nom ou prénom non renseigné : impossible de vérifier le matricule contre le référentiel'
          FROM r3 WHERE teacher_id IS NOT NULL AND (public.import_is_blank(nom) OR public.import_is_blank(prenom))
        UNION ALL
        SELECT ligne, 'enseignant_desactive',
               'enseignant désactivé dans le référentiel avec une date de fin antérieure au début de cette affectation : vérifier'
          FROM r3 WHERE teacher_id IS NOT NULL AND ref_date_fin IS NOT NULL AND date_debut IS NOT NULL AND date_debut > ref_date_fin
      ),
      bons AS (
        SELECT r3.*, a.id AS existante, a.date_debut AS a_debut, a.date_fin AS a_fin, a.unit_id AS a_unit
        FROM r3
        LEFT JOIN public.teacher_assignments a
          ON a.teacher_id = r3.teacher_id AND a.class_id = r3.class_id
         AND a.discipline = r3.disc_c AND a.school_year = r3.annee_c
        WHERE NOT EXISTS (SELECT 1 FROM m WHERE m.ligne = r3.ligne)
      )
      SELECT jsonb_build_object(
        'lignes', (SELECT count(*) FROM r3),
        'quarantaine', (SELECT coalesce(jsonb_agg(jsonb_build_object('ligne', ligne, 'motif', motif, 'detail', detail)
                                                  ORDER BY ligne, motif), '[]'::jsonb) FROM m),
        'avertissements', (SELECT coalesce(jsonb_agg(jsonb_build_object('ligne', ligne, 'motif', motif, 'detail', detail)
                                                      ORDER BY ligne, motif), '[]'::jsonb) FROM avert),
        'a_creer', (SELECT count(*) FROM bons WHERE existante IS NULL),
        'a_mettre_a_jour', (SELECT count(*) FROM bons
                             WHERE existante IS NOT NULL
                               AND (a_debut IS DISTINCT FROM date_debut OR a_fin IS DISTINCT FROM date_fin OR a_unit IS DISTINCT FROM unit_id)),
        'inchangees', (SELECT count(*) FROM bons
                        WHERE existante IS NOT NULL AND NOT (a_debut IS DISTINCT FROM date_debut OR a_fin IS DISTINCT FROM date_fin OR a_unit IS DISTINCT FROM unit_id)),
        'lignes_resolues', (SELECT coalesce(jsonb_agg(jsonb_build_object(
            'ligne', ligne, 'unit_id', unit_id, 'teacher_id', teacher_id, 'class_id', class_id,
            'discipline', disc_c, 'school_year', annee_c, 'date_debut', date_debut, 'date_fin', date_fin) ORDER BY ligne), '[]'::jsonb) FROM bons)
      ) INTO v_result;
      RETURN v_result;
    END;
    $$;

    -- Etape 2 de l'ecran : rapport de validation, AUCUNE ecriture.
    CREATE FUNCTION preview_assignment_import(p_rows jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
    AS $$
    BEGIN
      IF NOT public.app_is_central_admin() THEN
        RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501';
      END IF;
      RETURN public.analyze_assignment_import(p_rows) - 'lignes_resolues';
    END;
    $$;

    -- Etape 3 : application, TOUT OU RIEN, dans la transaction de l'appelant. Un refus est journalise puis rendu
    -- (statut 'refuse'), il ne leve pas d'exception : la trace du refus doit survivre.
    CREATE FUNCTION apply_assignment_import(p_rows jsonb, p_file_sha256 text, p_meta jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      v_analyse jsonb;
      v_refus boolean;
      v_log uuid;
      v_rapport jsonb;
    BEGIN
      IF NOT public.app_is_central_admin() THEN
        RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501';
      END IF;
      -- serialise les imports : les compteurs du rapport restent exacts
      PERFORM pg_advisory_xact_lock(hashtext('edutrack.assignment_import'));
      v_analyse := public.analyze_assignment_import(p_rows);
      v_refus := jsonb_array_length(v_analyse->'quarantaine') > 0
              OR jsonb_array_length(v_analyse->'lignes_resolues') = 0;
      v_rapport := v_analyse - 'lignes_resolues';
      IF jsonb_array_length(v_analyse->'lignes_resolues') = 0 AND jsonb_array_length(v_analyse->'quarantaine') = 0 THEN
        v_rapport := v_rapport || jsonb_build_object('raison', 'aucune ligne de donnees');
      END IF;

      -- id genere ici : INSERT ... RETURNING exigerait une policy SELECT, que le journal append-only n'a pas
      v_log := gen_random_uuid();
      INSERT INTO public.assignment_import_log
        (id, performed_by, file_sha256, statut, lignes, creees, mises_a_jour, inchangees, en_quarantaine, meta)
      VALUES (
        v_log, public.app_current_user_id(), p_file_sha256,
        CASE WHEN v_refus THEN 'refuse' ELSE 'applique' END,
        (v_analyse->>'lignes')::int,
        CASE WHEN v_refus THEN 0 ELSE (v_analyse->>'a_creer')::int END,
        CASE WHEN v_refus THEN 0 ELSE (v_analyse->>'a_mettre_a_jour')::int END,
        CASE WHEN v_refus THEN 0 ELSE (v_analyse->>'inchangees')::int END,
        jsonb_array_length(v_analyse->'quarantaine'),
        coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('avertissements', jsonb_array_length(v_analyse->'avertissements'))
      );

      IF v_refus THEN
        RETURN v_rapport || jsonb_build_object('statut', 'refuse', 'import_id', v_log);
      END IF;

      INSERT INTO public.teacher_assignments
        (unit_id, teacher_id, class_id, discipline, school_year, date_debut, date_fin, last_import_id)
      SELECT x.unit_id, x.teacher_id, x.class_id, x.discipline, x.school_year, x.date_debut, x.date_fin, v_log
      FROM jsonb_to_recordset(v_analyse->'lignes_resolues') AS x(
        unit_id uuid, teacher_id uuid, class_id uuid, discipline text, school_year text, date_debut date, date_fin date)
      ON CONFLICT (teacher_id, class_id, discipline, school_year) DO UPDATE
        SET unit_id = EXCLUDED.unit_id, date_debut = EXCLUDED.date_debut, date_fin = EXCLUDED.date_fin,
            last_import_id = EXCLUDED.last_import_id, updated_at = now()
        WHERE (public.teacher_assignments.date_debut, public.teacher_assignments.date_fin, public.teacher_assignments.unit_id)
              IS DISTINCT FROM (EXCLUDED.date_debut, EXCLUDED.date_fin, EXCLUDED.unit_id);
      RETURN v_rapport || jsonb_build_object('statut', 'applique', 'import_id', v_log);
    END;
    $$;

    /*
     * Chargement du referentiel officiel des enseignants (administrateur central). Entree : tableau JSON
     * { matricule, nom, prenom, emploi, discipline, code_discipline, site, cycle } - cles NORMALISEES : la
     * correspondance avec les colonnes du fichier officiel est faite par l'adaptateur (src/referentiel), pas ici.
     * Ne supprime jamais un enseignant absent du lot (les departs restent a decider).
     */
    CREATE FUNCTION load_teacher_referentiel(p_rows jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      v_creees int; v_maj int; v_inchangees int;
    BEGIN
      IF NOT public.app_is_central_admin() THEN
        RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501';
      END IF;
      IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 100000 THEN
        RAISE EXCEPTION 'referentiel invalide' USING ERRCODE = '22023';
      END IF;
      CREATE TEMP TABLE _ref ON COMMIT DROP AS
        SELECT x.* FROM jsonb_to_recordset(p_rows) AS x(
          matricule text, nom text, prenom text, emploi text, discipline text, code_discipline text, site text, cycle text);
      IF EXISTS (SELECT 1 FROM _ref WHERE public.import_is_blank(matricule) OR public.import_is_blank(nom) OR public.import_is_blank(prenom)) THEN
        RAISE EXCEPTION 'referentiel invalide : matricule, nom et prenom obligatoires' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM _ref GROUP BY public.normalize_unit_label(matricule) HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'referentiel invalide : matricule en double dans le lot' USING ERRCODE = '22023';
      END IF;
      SELECT count(*) INTO v_creees FROM _ref r
        WHERE NOT EXISTS (SELECT 1 FROM public.teachers t WHERE public.normalize_unit_label(t.matricule) = public.normalize_unit_label(r.matricule));
      SELECT count(*) INTO v_inchangees FROM _ref r JOIN public.teachers t
        ON public.normalize_unit_label(t.matricule) = public.normalize_unit_label(r.matricule)
        WHERE (t.nom, t.prenom, t.emploi, t.discipline, t.code_discipline, t.site, t.cycle)
              IS NOT DISTINCT FROM (r.nom, r.prenom, r.emploi, r.discipline, r.code_discipline, r.site, r.cycle);
      v_maj := (SELECT count(*) FROM _ref) - v_creees - v_inchangees;
      INSERT INTO public.teachers (matricule, nom, prenom, emploi, discipline, code_discipline, site, cycle)
        SELECT matricule, nom, prenom, emploi, discipline, code_discipline, site, cycle FROM _ref
      ON CONFLICT (public.normalize_unit_label(matricule)) DO UPDATE
        SET nom = EXCLUDED.nom, prenom = EXCLUDED.prenom, emploi = EXCLUDED.emploi, discipline = EXCLUDED.discipline,
            code_discipline = EXCLUDED.code_discipline, site = EXCLUDED.site, cycle = EXCLUDED.cycle, updated_at = now()
        WHERE (public.teachers.nom, public.teachers.prenom, public.teachers.emploi, public.teachers.discipline,
               public.teachers.code_discipline, public.teachers.site, public.teachers.cycle)
              IS DISTINCT FROM (EXCLUDED.nom, EXCLUDED.prenom, EXCLUDED.emploi, EXCLUDED.discipline,
                                EXCLUDED.code_discipline, EXCLUDED.site, EXCLUDED.cycle);
      DROP TABLE _ref;
      RETURN jsonb_build_object('crees', v_creees, 'mis_a_jour', v_maj, 'inchanges', v_inchangees);
    END;
    $$;

    -- Depart / reprise d'un enseignant : date de fin posee (ou NULL pour reactiver), jamais de suppression.
    CREATE FUNCTION set_teacher_end_date(p_matricule text, p_date_fin date) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE v_id uuid; v_avant date;
    BEGIN
      IF NOT public.app_is_central_admin() THEN
        RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501';
      END IF;
      SELECT id, date_fin INTO v_id, v_avant FROM public.teachers
        WHERE public.normalize_unit_label(matricule) = public.normalize_unit_label(p_matricule);
      IF v_id IS NULL THEN
        RAISE EXCEPTION 'matricule absent du referentiel' USING ERRCODE = 'P0002';
      END IF;
      UPDATE public.teachers SET date_fin = p_date_fin, updated_at = now() WHERE id = v_id;
      INSERT INTO public.teacher_status_log (teacher_id, date_fin_avant, date_fin_apres, performed_by)
        VALUES (v_id, v_avant, p_date_fin, public.app_current_user_id());
      RETURN jsonb_build_object('date_fin_avant', v_avant, 'date_fin_apres', p_date_fin);
    END;
    $$;

    REVOKE ALL ON FUNCTION set_teacher_end_date(text, date) FROM PUBLIC;
    REVOKE ALL ON FUNCTION teachers_never_deleted() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION set_teacher_end_date(text, date) TO app_role;
    REVOKE ALL ON FUNCTION import_is_blank(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION import_safe_date(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION analyze_assignment_import(jsonb) FROM PUBLIC;
    REVOKE ALL ON FUNCTION preview_assignment_import(jsonb) FROM PUBLIC;
    REVOKE ALL ON FUNCTION apply_assignment_import(jsonb, text, jsonb) FROM PUBLIC;
    REVOKE ALL ON FUNCTION load_teacher_referentiel(jsonb) FROM PUBLIC;
    REVOKE ALL ON TABLE import_closed_values, user_roles, role_audit_log, teachers, teacher_status_log, assignment_import_log, teacher_assignments FROM PUBLIC;
    -- Seules fonctions accordees a app_role : chacune controle ELLE-MEME le role (acces refuse sinon).
    GRANT EXECUTE ON FUNCTION preview_assignment_import(jsonb) TO app_role;
    GRANT EXECUTE ON FUNCTION apply_assignment_import(jsonb, text, jsonb) TO app_role;
    GRANT EXECUTE ON FUNCTION load_teacher_referentiel(jsonb) TO app_role;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    REVOKE EXECUTE ON FUNCTION preview_assignment_import(jsonb), apply_assignment_import(jsonb, text, jsonb), load_teacher_referentiel(jsonb), set_teacher_end_date(text, date) FROM app_role;
    DROP FUNCTION IF EXISTS set_teacher_end_date(text, date);
    DROP FUNCTION IF EXISTS load_teacher_referentiel(jsonb);
    DROP FUNCTION IF EXISTS apply_assignment_import(jsonb, text, jsonb);
    DROP FUNCTION IF EXISTS preview_assignment_import(jsonb);
    DROP FUNCTION IF EXISTS analyze_assignment_import(jsonb);
    DROP FUNCTION IF EXISTS import_safe_date(text);
    DROP FUNCTION IF EXISTS import_is_blank(text);
    REVOKE SELECT ON v_my_roles, v_teachers, v_teacher_assignments FROM app_role;
    DROP VIEW IF EXISTS v_teacher_assignments;
    DROP VIEW IF EXISTS v_teachers;
    DROP VIEW IF EXISTS v_my_roles;
    DROP TABLE IF EXISTS teacher_assignments;
    DROP TABLE IF EXISTS assignment_import_log;
    DROP TABLE IF EXISTS teacher_status_log;
    DROP TABLE IF EXISTS teachers;
    DROP FUNCTION IF EXISTS teachers_never_deleted();
    DROP FUNCTION IF EXISTS revoke_user_role(uuid, text, uuid);
    DROP FUNCTION IF EXISTS grant_user_role(uuid, text, uuid);
    DROP FUNCTION IF EXISTS app_is_central_admin();
    DROP TABLE IF EXISTS role_audit_log;
    DROP TABLE IF EXISTS user_roles;
    DROP TABLE IF EXISTS import_closed_values;
    ALTER TABLE units DROP COLUMN IF EXISTS cycle;
  `);
};
