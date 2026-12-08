/*
 * Migration 25 - la base verifie la COHERENCE ARITHMETIQUE du score a la soumission (revue du directeur de projet, 08/12/2026).
 *
 * submit_observation recevait l'instantane du resultat sans le controler : la garantie « calcule par le serveur » ne reposait que sur
 * le service applicatif. Elle est maintenant doublee en base, non pour la securite (un portail compromis, tout est perdu) mais parce
 * qu'un score qui ne correspond pas a ses propres niveaux est un defaut quelle qu'en soit la cause : mauvaise version lue, niveaux
 * perimes, bogue du service. Controle : score = 25 x Σ(poids x niveau) / Σ(poids observes) a `decimales`, NO renormalises, poids de la
 * version referencee par la fiche. Code dedie EV002. La classe n'est PAS recalculee (conditions bloquantes et cascade = vraie logique,
 * a ne pas recopier en SQL) : seule son appartenance a la version est verifiee.
 * Rejouee sous SET LOCAL ROLE app_functions_owner (ADR 0004). down refuse : retour arriere = restauration de la sauvegarde.
 */
exports.up = (pgm) => {
  pgm.sql(`
    SET LOCAL ROLE app_functions_owner;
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
      v_num numeric;
      v_den numeric;
      v_score numeric;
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

      -- COHERENCE DU SCORE (arithmetique, pas de logique de classe) : score = 25 x Σ(poids x niveau) / Σ(poids observes), arrondi moitie
      -- superieure a decimales. Les NO sortent du calcul (renormalisation). Les poids viennent de la version que la fiche REFERENCE.
      -- Un score qui ne correspond pas a ses propres niveaux est un defaut, quelle qu'en soit la cause (mauvaise version lue, niveaux
      -- perimes, bogue du service). La CLASSE reste applicative (conditions bloquantes et cascade) ; seule son appartenance a la version est verifiee.
      SELECT sum(i.poids * (o.positionnement ->> i.code)::int), sum(i.poids) INTO v_num, v_den
        FROM public.observation_indicateurs i
       WHERE i.version_id = o.referentiel_version_id AND (o.positionnement ->> i.code) <> 'NO';
      IF v_den IS NULL OR v_den = 0 THEN RAISE EXCEPTION 'aucun indicateur observe : score incalculable' USING ERRCODE = '23514'; END IF;
      v_score := round(25 * v_num / v_den, par.decimales);
      IF (p_resultat ->> 'score')::numeric IS DISTINCT FROM v_score THEN
        RAISE EXCEPTION 'score incoherent avec les niveaux : recu %, attendu %', p_resultat ->> 'score', v_score USING ERRCODE = 'EV002';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.observation_classes c WHERE c.version_id = o.referentiel_version_id AND c.code = p_resultat ->> 'classe') THEN
        RAISE EXCEPTION 'classe inconnue de la version du referentiel : %', p_resultat ->> 'classe' USING ERRCODE = 'EV002';
      END IF;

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
  throw new Error("down de la migration 25 REFUSE : le retour arriere est la restauration de la sauvegarde (voir docs/deploiement/migrations-module-a.md).");
};
