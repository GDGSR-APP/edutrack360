/*
 * Migration 24 - deux corrections de la couche d'acces aux observations (revue du directeur de projet, 08/12/2026).
 *
 * 1. get_observation_referentiel accepte l'IDENTIFIANT de version (p_version_id) : la fiche porte referentiel_version_id, qui
 *    est la cle ; le code n'est qu'un libelle. Resoudre par libelle quand on tient la cle prendrait le probleme a l'envers.
 *    La signature change (deux parametres, defauts NULL) : l'ancienne est remplacee, les appels existants restent valides.
 * 2. Une revision perimee n'emet plus 40001 (echec de serialisation PostgreSQL, qui demande un REJEU silencieux) mais un code
 *    distinct, EV001 : l'ecran ne doit afficher « recharger » que pour un vrai conflit de revision.
 *
 * Les fonctions restent a app_functions_owner (ADR 0004) : tout se fait sous SET LOCAL ROLE, sinon REVOKE/GRANT et CREATE OR
 * REPLACE seraient sans effet ou refuses (lecon des migrations 10 a 19). Retour arriere = restauration de la sauvegarde.
 */
exports.up = (pgm) => {
  pgm.sql(`
    SET LOCAL ROLE app_functions_owner;
    DROP FUNCTION get_observation_referentiel(text);
    CREATE FUNCTION get_observation_referentiel(p_version text DEFAULT NULL, p_version_id uuid DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      v_id uuid;
      v_doc jsonb;
    BEGIN
      IF public.app_current_user_id() IS NULL THEN
        RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501';
      END IF;
      IF p_version IS NOT NULL AND p_version_id IS NOT NULL THEN
        RAISE EXCEPTION 'un seul critere de version : le code OU l''identifiant' USING ERRCODE = '22023';
      END IF;
      -- l'IDENTIFIANT est la cle (une fiche porte referentiel_version_id) ; le code n'est qu'un libelle, garde pour « la version courante »
      IF p_version_id IS NOT NULL THEN
        SELECT id INTO v_id FROM public.observation_referentiel_versions WHERE id = p_version_id;
      ELSE
        SELECT id INTO v_id FROM public.observation_referentiel_versions
         WHERE p_version IS NULL OR code = p_version
         ORDER BY publie_le DESC, code DESC LIMIT 1;
      END IF;
      IF v_id IS NULL THEN
        RAISE EXCEPTION 'aucun referentiel d''observation publie' USING ERRCODE = 'P0002';
      END IF;
      SELECT jsonb_build_object(
        'version', (SELECT jsonb_build_object('code', code, 'libelle', libelle, 'date_effet', date_effet, 'source', source,
                                              'document_sha256', document_sha256, 'publie_le', publie_le)
                      FROM public.observation_referentiel_versions WHERE id = v_id),
        'niveaux', (SELECT coalesce(jsonb_agg(jsonb_build_object('niveau', niveau, 'libelle', libelle, 'points', points,
                                                                 'seuil_exigence', seuil_exigence) ORDER BY niveau), '[]'::jsonb)
                      FROM public.observation_niveaux WHERE version_id = v_id),
        'domaines', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', code, 'libelle', libelle, 'poids', poids,
                                                                  'position', position) ORDER BY position), '[]'::jsonb)
                       FROM public.observation_domaines WHERE version_id = v_id),
        'indicateurs', (SELECT coalesce(jsonb_agg(jsonb_build_object(
              'code', i.code, 'domaine', i.domaine_code, 'libelle', i.libelle, 'poids', i.poids, 'critique', i.critique,
              'definition', i.definition, 'mode_mesure', i.mode_mesure, 'position', i.position,
              'descripteurs', (SELECT coalesce(jsonb_object_agg(d.niveau::text, d.texte), '{}'::jsonb)
                                 FROM public.observation_descripteurs d WHERE d.version_id = v_id AND d.indicateur_code = i.code),
              'illustrations', (SELECT coalesce(jsonb_object_agg(l.discipline, l.texte), '{}'::jsonb)
                                  FROM public.observation_illustrations l WHERE l.version_id = v_id AND l.indicateur_code = i.code)
            ) ORDER BY i.position), '[]'::jsonb)
                          FROM public.observation_indicateurs i WHERE i.version_id = v_id),
        'mesures', (SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
              'code', m.code, 'libelle', m.libelle, 'type', m.type, 'indicateur', m.indicateur_code, 'stockage', m.stockage,
              'definition', m.definition, 'a_confirmer', m.a_confirmer, 'bornes', m.bornes, 'nombre', m.nombre, 'position', m.position,
              'options', (SELECT jsonb_agg(jsonb_build_object('code', o.code, 'libelle', o.libelle) ORDER BY o.position)
                            FROM public.observation_mesure_options o WHERE o.version_id = v_id AND o.mesure_code = m.code)
            )) ORDER BY m.position), '[]'::jsonb)
                      FROM public.observation_mesures m WHERE m.version_id = v_id),
        'lacunes_mesures', (SELECT lacunes_mesures FROM public.observation_referentiel_versions WHERE id = v_id),
        'classes', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', code, 'libelle', libelle, 'score_min', score_min,
                                                                 'niveau_min', niveau_min,
                                                                 'max_niveau1_non_critiques', max_niveau1_non_critiques,
                                                                 'position', position) ORDER BY position), '[]'::jsonb)
                      FROM public.observation_classes WHERE version_id = v_id),
        'parametres', (SELECT jsonb_build_object('max_no', max_no, 'critique_niveau1_bloquant', critique_niveau1_bloquant,
                                                 'nb_niveau1_bloquant', nb_niveau1_bloquant, 'decimales', decimales,
                                                 'observations_annuelles_minimum', observations_annuelles_minimum)
                         FROM public.observation_parametres WHERE version_id = v_id)
      ) INTO v_doc;
      RETURN v_doc;
    END;
    $$;
    REVOKE ALL ON FUNCTION get_observation_referentiel(text, uuid) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION get_observation_referentiel(text, uuid) TO app_role;

    CREATE OR REPLACE FUNCTION save_observation(p_id uuid, p_base_revision int, p_patch jsonb)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      uid uuid := public.app_current_user_id();
      o public.observations%ROWTYPE;
      k text;
      permises text[] := ARRAY['date_seance','horaire','duree_prevue_s','objet','effectif_present','duree_seance_s','temps_actif_s','temps_mort_s',
                               'engages_1','engages_2','engages_3','reussites_sortie','mesures','notes','positionnement','faits'];
    BEGIN
      IF uid IS NULL THEN RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501'; END IF;
      IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN RAISE EXCEPTION 'modification invalide' USING ERRCODE = '22023'; END IF;
      FOR k IN SELECT jsonb_object_keys(p_patch) LOOP
        IF NOT (k = ANY (permises)) THEN RAISE EXCEPTION 'champ inconnu ou non modifiable : %', k USING ERRCODE = '22023'; END IF;
      END LOOP;
      SELECT * INTO o FROM public.observations WHERE id = p_id AND evaluateur_id = uid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'observation inaccessible' USING ERRCODE = '42501'; END IF;
      IF o.statut <> 'brouillon' THEN RAISE EXCEPTION 'observation validee : lecture seule' USING ERRCODE = '55006'; END IF;
      IF o.revision <> p_base_revision THEN
        RAISE EXCEPTION 'conflit de revision' USING ERRCODE = 'EV001', DETAIL = 'revision courante ' || o.revision;
      END IF;
      UPDATE public.observations SET
        date_seance = CASE WHEN p_patch ? 'date_seance' THEN (p_patch->>'date_seance')::date ELSE date_seance END,
        horaire = CASE WHEN p_patch ? 'horaire' THEN (p_patch->>'horaire')::time ELSE horaire END,
        duree_prevue_s = CASE WHEN p_patch ? 'duree_prevue_s' THEN (p_patch->>'duree_prevue_s')::int ELSE duree_prevue_s END,
        objet = CASE WHEN p_patch ? 'objet' THEN p_patch->>'objet' ELSE objet END,
        effectif_present = CASE WHEN p_patch ? 'effectif_present' THEN (p_patch->>'effectif_present')::int ELSE effectif_present END,
        duree_seance_s = CASE WHEN p_patch ? 'duree_seance_s' THEN (p_patch->>'duree_seance_s')::int ELSE duree_seance_s END,
        temps_actif_s = CASE WHEN p_patch ? 'temps_actif_s' THEN (p_patch->>'temps_actif_s')::int ELSE temps_actif_s END,
        temps_mort_s = CASE WHEN p_patch ? 'temps_mort_s' THEN (p_patch->>'temps_mort_s')::int ELSE temps_mort_s END,
        engages_1 = CASE WHEN p_patch ? 'engages_1' THEN (p_patch->>'engages_1')::int ELSE engages_1 END,
        engages_2 = CASE WHEN p_patch ? 'engages_2' THEN (p_patch->>'engages_2')::int ELSE engages_2 END,
        engages_3 = CASE WHEN p_patch ? 'engages_3' THEN (p_patch->>'engages_3')::int ELSE engages_3 END,
        reussites_sortie = CASE WHEN p_patch ? 'reussites_sortie' THEN (p_patch->>'reussites_sortie')::int ELSE reussites_sortie END,
        mesures = CASE WHEN p_patch ? 'mesures' THEN p_patch->'mesures' ELSE mesures END,
        notes = CASE WHEN p_patch ? 'notes' THEN p_patch->'notes' ELSE notes END,
        positionnement = CASE WHEN p_patch ? 'positionnement' THEN p_patch->'positionnement' ELSE positionnement END,
        faits = CASE WHEN p_patch ? 'faits' THEN p_patch->'faits' ELSE faits END,
        revision = revision + 1,
        maj_le = now()
      WHERE id = p_id
      RETURNING * INTO o;
      RETURN jsonb_build_object('id', o.id, 'revision', o.revision, 'maj_le', o.maj_le);
    END $$;

    CREATE OR REPLACE FUNCTION submit_observation(p_id uuid, p_base_revision int, p_resultat jsonb)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      uid uuid := public.app_current_user_id();
      o public.observations%ROWTYPE;
      par public.observation_parametres%ROWTYPE;
      v_ind record;
      v_val jsonb;
      v_no int := 0;
      v_ref timestamptz;
      v_delai numeric(8,1);
      v_hors boolean;
    BEGIN
      IF uid IS NULL THEN RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501'; END IF;
      SELECT * INTO o FROM public.observations WHERE id = p_id AND evaluateur_id = uid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'observation inaccessible' USING ERRCODE = '42501'; END IF;
      IF o.statut <> 'brouillon' THEN RAISE EXCEPTION 'observation deja validee' USING ERRCODE = '55006'; END IF;
      IF o.revision <> p_base_revision THEN
        RAISE EXCEPTION 'conflit de revision' USING ERRCODE = 'EV001', DETAIL = 'revision courante ' || o.revision;
      END IF;
      IF p_resultat IS NULL OR jsonb_typeof(p_resultat) <> 'object' OR NOT (p_resultat ? 'score' AND p_resultat ? 'classe') THEN
        RAISE EXCEPTION 'instantane du resultat invalide' USING ERRCODE = '22023';
      END IF;
      IF p_resultat->>'versionReferentiel' IS DISTINCT FROM (SELECT code FROM public.observation_referentiel_versions WHERE id = o.referentiel_version_id) THEN
        RAISE EXCEPTION 'le resultat n''a pas ete calcule avec la version du referentiel de l''observation' USING ERRCODE = '22023';
      END IF;
      SELECT * INTO par FROM public.observation_parametres WHERE version_id = o.referentiel_version_id;

      -- positionnement : treize indicateurs, niveau 1 a 4 ou NO ; au plus max_no NO, jamais sur un critique ; faits au niveau 1
      FOR v_ind IN SELECT code, critique FROM public.observation_indicateurs WHERE version_id = o.referentiel_version_id ORDER BY position LOOP
        v_val := o.positionnement -> v_ind.code;
        IF v_val IS NULL OR jsonb_typeof(v_val) = 'null' THEN
          RAISE EXCEPTION 'positionnement incomplet : % sans niveau', v_ind.code USING ERRCODE = '23514';
        ELSIF v_val = '"NO"'::jsonb THEN
          v_no := v_no + 1;
          IF v_ind.critique THEN RAISE EXCEPTION 'NO interdit sur l''indicateur critique %', v_ind.code USING ERRCODE = '23514'; END IF;
        ELSIF NOT (v_val IN ('1'::jsonb, '2'::jsonb, '3'::jsonb, '4'::jsonb)) THEN
          RAISE EXCEPTION 'niveau invalide pour %', v_ind.code USING ERRCODE = '23514';
        ELSIF v_val = '1'::jsonb AND btrim(coalesce(o.faits ->> v_ind.code, '')) = '' THEN
          RAISE EXCEPTION 'faits observes obligatoires au niveau 1 : %', v_ind.code USING ERRCODE = '23514';
        END IF;
      END LOOP;
      IF v_no > par.max_no THEN RAISE EXCEPTION '% indicateurs NO : au plus %', v_no, par.max_no USING ERRCODE = '23514'; END IF;
      -- mesures stockees en json : chacune doit etre renseignee (rien n'est estime ; 0 est une valeur, l'absence non)
      FOR v_ind IN SELECT code FROM public.observation_mesures WHERE version_id = o.referentiel_version_id AND stockage = 'json' LOOP
        IF o.mesures -> v_ind.code IS NULL OR jsonb_typeof(o.mesures -> v_ind.code) = 'null' THEN
          RAISE EXCEPTION 'mesure a renseigner : %', v_ind.code USING ERRCODE = '23514';
        END IF;
      END LOOP;

      -- delai de positionnement : de la SEANCE (date + horaire, heure du Maroc) a la validation (horloge serveur)
      v_ref := (o.date_seance + coalesce(o.horaire, time '00:00')) AT TIME ZONE 'Africa/Casablanca';
      IF v_ref > now() THEN RAISE EXCEPTION 'la seance n''a pas encore eu lieu' USING ERRCODE = '22023'; END IF;
      v_delai := round((extract(epoch FROM (now() - v_ref)) / 3600)::numeric, 1);
      v_hors := v_delai > 48;

      INSERT INTO public.observation_etats (observation_id, cause, revision, instantane) VALUES (o.id, 'avant_soumission', o.revision, to_jsonb(o));
      UPDATE public.observations SET statut = 'valide', valide_le = now(), valide_par = uid, resultat = p_resultat,
             delai_positionnement_h = v_delai, hors_delai = v_hors, revision = revision + 1, maj_le = now()
       WHERE id = o.id RETURNING * INTO o;
      INSERT INTO public.observation_etats (observation_id, cause, revision, instantane) VALUES (o.id, 'soumission', o.revision, to_jsonb(o));
      INSERT INTO public.observation_evenements (observation_id, type, acteur_id, details)
      VALUES (o.id, 'soumission', uid, jsonb_build_object('delai_h', v_delai, 'hors_delai', v_hors, 'score', p_resultat->'score', 'classe', p_resultat->'classe'));
      RETURN jsonb_build_object('id', o.id, 'revision', o.revision, 'statut', o.statut, 'valide_le', o.valide_le, 'delai_positionnement_h', v_delai, 'hors_delai', v_hors);
    END $$;
    RESET ROLE;
  `);
};

exports.down = () => {
  throw new Error("down de la migration 24 REFUSE : le retour arriere est la restauration de la sauvegarde (voir docs/deploiement/migrations-module-a.md).");
};
