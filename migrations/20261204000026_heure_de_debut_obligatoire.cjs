/*
 * Migration 26 - l'heure de DEBUT de la seance est obligatoire, et prise a la creation (revue du directeur de projet, 08/12/2026).
 *
 * Le delai de 48 h de positionnement est une mesure de conformite : il court depuis le debut de la seance (date + heure, heure du
 * Maroc). Une fiche sans heure retombait sur minuit : deux fiches pouvaient afficher un nombre d'heures plausible calcule sur deux
 * bases differentes, sans que rien ne le signale. Une observation ne se supprime pas : une fiche creee sans heure y resterait.
 *
 *  1. observations.horaire devient NOT NULL. La migration REFUSE de s'appliquer s'il reste une fiche sans heure : elle n'en invente
 *     jamais une (une heure inventee fausserait justement ce delai). Il faut d'abord la renseigner, par le chemin normal
 *     (save_observation, qui laisse revision et trace) ; une fiche DEJA VALIDEE sans heure ne peut plus etre modifiee et
 *     demanderait une decision du directeur de projet.
 *  2. create_observation prend l'heure (p_horaire) et la refuse si elle manque : la fiche n'existe jamais sans heure, il n'y a plus
 *     deux ecritures. La signature change : l'ancienne est supprimee (un appel sans heure ne peut plus aboutir).
 *  3. Une fiche existante ne peut pas non plus etre « videe » de son heure : save_observation avec horaire null echoue sur NOT NULL.
 *
 * Les fonctions restent a app_functions_owner (ADR 0004) : SET LOCAL ROLE. Retour arriere = restauration de la sauvegarde.
 */
exports.up = (pgm) => {
  pgm.sql(`
    DO $$
    DECLARE n int;
    BEGIN
      SELECT count(*) INTO n FROM observations WHERE horaire IS NULL;
      IF n > 0 THEN
        RAISE EXCEPTION 'migration 26 refusee : % fiche(s) sans heure de debut. Renseigner l''heure (save_observation) avant de migrer ; aucune heure n''est inventee.', n;
      END IF;
    END $$;
    ALTER TABLE observations ALTER COLUMN horaire SET NOT NULL;

    SET LOCAL ROLE app_functions_owner;
    DROP FUNCTION create_observation(uuid, uuid, uuid, text, text, date);
    CREATE FUNCTION create_observation(p_id uuid, p_class_id uuid, p_teacher_id uuid, p_discipline text, p_mode text, p_date_seance date, p_horaire time)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      uid uuid := public.app_current_user_id();
      v_unit uuid;
      v_version uuid;
      o public.observations%ROWTYPE;
    BEGIN
      IF uid IS NULL THEN RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501'; END IF;
      IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = uid AND role IN ('evaluateur', 'direction_pedagogique')) THEN
        RAISE EXCEPTION 'role evaluateur ou direction pedagogique requis' USING ERRCODE = '42501';
      END IF;
      IF p_mode NOT IN ('direct', 'differe') THEN RAISE EXCEPTION 'mode de saisie invalide : %', p_mode USING ERRCODE = '22023'; END IF;
      IF p_date_seance IS NULL THEN RAISE EXCEPTION 'date de la seance requise' USING ERRCODE = '22023'; END IF;
      IF p_horaire IS NULL THEN RAISE EXCEPTION 'heure de debut de la seance requise' USING ERRCODE = '22023'; END IF;
      SELECT unit_id INTO v_unit FROM public.classes WHERE id = p_class_id AND unit_id = ANY (public.app_current_unit_ids());
      IF v_unit IS NULL THEN RAISE EXCEPTION 'classe hors perimetre' USING ERRCODE = '42501'; END IF;
      IF NOT EXISTS (SELECT 1 FROM public.teacher_assignments WHERE teacher_id = p_teacher_id AND class_id = p_class_id AND discipline = p_discipline) THEN
        RAISE EXCEPTION 'aucune affectation pour cet enseignant, cette classe et cette discipline' USING ERRCODE = '22023';
      END IF;
      SELECT id INTO v_version FROM public.observation_referentiel_versions ORDER BY publie_le DESC, code DESC LIMIT 1;
      IF v_version IS NULL THEN RAISE EXCEPTION 'aucun referentiel d''observation publie' USING ERRCODE = 'P0002'; END IF;

      INSERT INTO public.observations (id, evaluateur_id, unit_id, class_id, teacher_id, discipline, mode, referentiel_version_id, date_seance, horaire)
      VALUES (p_id, uid, v_unit, p_class_id, p_teacher_id, p_discipline, p_mode, v_version, p_date_seance, p_horaire)
      ON CONFLICT (id) DO NOTHING;
      -- idempotence : meme identifiant ET meme auteur = creation deja faite ; sinon refus
      SELECT * INTO o FROM public.observations WHERE id = p_id AND evaluateur_id = uid;
      IF NOT FOUND THEN RAISE EXCEPTION 'identifiant deja utilise' USING ERRCODE = '42501'; END IF;
      IF NOT EXISTS (SELECT 1 FROM public.observation_evenements WHERE observation_id = p_id AND type = 'creation') THEN
        INSERT INTO public.observation_evenements (observation_id, type, acteur_id, details)
        VALUES (p_id, 'creation', uid, jsonb_build_object('mode', p_mode, 'unit_id', v_unit));
      END IF;
      RETURN jsonb_build_object('id', o.id, 'revision', o.revision, 'saisie_le', o.saisie_le, 'maj_le', o.maj_le, 'statut', o.statut, 'mode', o.mode);
    END $$;
    REVOKE ALL ON FUNCTION create_observation(uuid, uuid, uuid, text, text, date, time) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION create_observation(uuid, uuid, uuid, text, text, date, time) TO app_role;
    RESET ROLE; -- sans cela, l'insertion dans pgmigrations (meme transaction) se ferait sous app_functions_owner : refusee
  `);
};

exports.down = () => {
  throw new Error("Migration 26 : pas de retour arriere automatique. Restaurer la sauvegarde.");
};
