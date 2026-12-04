/*
 * Module observation : PERSISTANCE des observations (decisions du directeur de projet, 04/12/2026).
 *
 *  - UN SEUL type d'observation, deux modes de saisie (direct / differe) enregistres comme CHAMP immuable : les mesures
 *    stockees sont identiques, les scores restent comparables d'un evaluateur a l'autre.
 *  - Enregistrement serveur en continu des la preparation : un BROUILLON n'est jamais refuse pour incompletude ou
 *    incoherence (seuls les types sont controles) ; les coherences entre mesures (temps actif + temps mort <= duree,
 *    engages <= effectif sur chaque releve, reussites <= effectif) sont exigees a la VALIDATION (CHECK conditionnel + fonction).
 *  - Concurrence optimiste : chaque ecriture porte la revision sur laquelle elle s'appuie ; une ecriture perimee est refusee
 *    (40001), jamais ecrasee (tablette hors ligne qui se reconnecte).
 *  - Visibilite : l'evaluateur auteur, PLUS (direction pedagogique OU cellule centrale) dans le perimetre d'unites de l'appelant.
 *    Jamais un autre evaluateur, meme dans la meme unite. evaluateur_id et unit_id sont des colonnes explicites.
 *  - Validee = lecture seule (trigger). Reouverture : demande motivee de l'auteur, autorisation par un AUTRE utilisateur habilite,
 *    evenement d'audit, instantane de l'etat anterieur. Rien n'est jamais supprime ; brouillon conserve comme etat anterieur.
 *  - Date de la seance (client) et date de saisie / validation (horloge SERVEUR) sont separees. Le delai de 48 h (section 12 :
 *    « dans les 48 heures, l'evaluateur positionne chaque indicateur, calcule le score… ») est CALCULE et enregistre a la
 *    validation ; le document ne dit pas que c'est bloquant : c'est un indicateur (hors_delai), pas un refus.
 *  - Le score n'est jamais accepte tel quel : le serveur recalcule avec le moteur et fournit un INSTANTANE du resultat,
 *    enregistre avec l'identifiant de version du referentiel. Les mesures et le positionnement restent la source.
 *
 * Droits (A1) : app_role n'a AUCUN grant de table ; lecture par v_observations, ecritures par fonctions SECURITY DEFINER
 * (search_path vide) qui controlent ELLES-MEMES identite, role, perimetre et statut. Proprietaire : edutrack_schema_owner,
 * comme les fonctions d'import (migration 19) ; un proprietaire dedie reste possible (voir docs/referentiel/arbitrages-observation.md).
 */

const MODES = "('direct', 'differe')";

exports.up = (pgm) => {
  pgm.sql(`
    -- ------------------------------------------------------------------ roles
    -- ARBITRAGE EN ATTENTE : « cellule_centrale » est-il le meme role que admin_fonctionnel_central ? Ici, un role distinct ;
    -- l'administrateur central n'a AUCUN acces aux observations par ce seul role.
    ALTER TABLE user_roles DROP CONSTRAINT user_roles_role_check;
    ALTER TABLE user_roles ADD CONSTRAINT user_roles_role_check
      CHECK (role IN ('admin_fonctionnel_central', 'evaluateur', 'direction_pedagogique', 'cellule_centrale'));

    -- ------------------------------------------------------------------ observations
    CREATE TABLE observations (
      id uuid PRIMARY KEY,                       -- genere par le client : une creation rejouee est idempotente
      evaluateur_id uuid NOT NULL REFERENCES users(id),
      unit_id uuid NOT NULL REFERENCES units(id),
      class_id uuid NOT NULL REFERENCES classes(id),
      teacher_id uuid NOT NULL REFERENCES teachers(id),
      discipline text NOT NULL,
      mode text NOT NULL CHECK (mode IN ${MODES}),
      statut text NOT NULL DEFAULT 'brouillon' CHECK (statut IN ('brouillon', 'valide')),
      referentiel_version_id uuid NOT NULL REFERENCES observation_referentiel_versions(id),
      revision int NOT NULL DEFAULT 1,
      -- date de la SEANCE (fournie par l'evaluateur) : distincte des dates de saisie/validation (horloge serveur)
      date_seance date NOT NULL,
      horaire time,
      duree_prevue_s int CHECK (duree_prevue_s > 0),
      objet text,
      effectif_present int CHECK (effectif_present >= 1),
      -- mesures canoniques : secondes et comptages entiers, identiques dans les deux modes
      duree_seance_s int CHECK (duree_seance_s >= 0),
      temps_actif_s int CHECK (temps_actif_s >= 0),
      temps_mort_s int CHECK (temps_mort_s >= 0),
      engages_1 int CHECK (engages_1 >= 0),
      engages_2 int CHECK (engages_2 >= 0),
      engages_3 int CHECK (engages_3 >= 0),
      reussites_sortie int CHECK (reussites_sortie >= 0),
      mesures jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(mesures) = 'object'),
      notes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(notes) = 'array'),
      positionnement jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(positionnement) = 'object'),
      faits jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(faits) = 'object'),
      resultat jsonb,                            -- instantane du moteur (PROVISOIRE), calcule par le serveur
      saisie_le timestamptz NOT NULL DEFAULT now(),
      maj_le timestamptz NOT NULL DEFAULT now(),
      valide_le timestamptz,
      valide_par uuid REFERENCES users(id),
      delai_positionnement_h numeric(8,1),
      hors_delai boolean,
      CONSTRAINT brouillon_sans_validation CHECK (statut = 'valide' OR (valide_le IS NULL AND valide_par IS NULL AND resultat IS NULL AND hors_delai IS NULL)),
      -- LES COHERENCES NE S'APPLIQUENT QU'A UNE OBSERVATION VALIDEE : un brouillon n'est jamais rejete
      CONSTRAINT valide_complete_et_coherente CHECK (statut <> 'valide' OR (
        valide_le IS NOT NULL AND valide_par IS NOT NULL AND resultat IS NOT NULL AND hors_delai IS NOT NULL
        AND effectif_present IS NOT NULL AND duree_seance_s IS NOT NULL AND temps_actif_s IS NOT NULL AND temps_mort_s IS NOT NULL
        AND engages_1 IS NOT NULL AND engages_2 IS NOT NULL AND engages_3 IS NOT NULL AND reussites_sortie IS NOT NULL
        AND temps_actif_s + temps_mort_s <= duree_seance_s
        AND engages_1 <= effectif_present AND engages_2 <= effectif_present AND engages_3 <= effectif_present
        AND reussites_sortie <= effectif_present))
    );
    CREATE INDEX observations_evaluateur ON observations (evaluateur_id, date_seance DESC);
    CREATE INDEX observations_unite ON observations (unit_id, date_seance DESC);

    -- historique : etats anterieurs (instantanes), JAMAIS une ligne par saisie
    CREATE TABLE observation_etats (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      seq bigint GENERATED ALWAYS AS IDENTITY,
      observation_id uuid NOT NULL REFERENCES observations(id),
      cause text NOT NULL CHECK (cause IN ('avant_soumission', 'soumission', 'reouverture')),
      revision int NOT NULL,
      instantane jsonb NOT NULL,
      cree_le timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    -- audit : evenements, append-only
    CREATE TABLE observation_evenements (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      seq bigint GENERATED ALWAYS AS IDENTITY,
      observation_id uuid NOT NULL REFERENCES observations(id),
      type text NOT NULL CHECK (type IN ('creation', 'soumission', 'demande_reouverture', 'reouverture_autorisee', 'reouverture_refusee')),
      acteur_id uuid NOT NULL REFERENCES users(id),
      motif text,
      details jsonb,
      cree_le timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE INDEX observation_evenements_obs ON observation_evenements (observation_id, seq);

    -- ------------------------------------------------------------------ immuabilite
    CREATE FUNCTION observations_garde() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP <> 'UPDATE' THEN
        RAISE EXCEPTION 'une observation n''est jamais supprimee' USING ERRCODE = '23001';
      END IF;
      IF NEW.id <> OLD.id OR NEW.evaluateur_id <> OLD.evaluateur_id OR NEW.unit_id <> OLD.unit_id OR NEW.class_id <> OLD.class_id
         OR NEW.teacher_id <> OLD.teacher_id OR NEW.discipline <> OLD.discipline OR NEW.mode <> OLD.mode
         OR NEW.referentiel_version_id <> OLD.referentiel_version_id OR NEW.saisie_le <> OLD.saisie_le THEN
        RAISE EXCEPTION 'identite, mode et version du referentiel d''une observation sont immuables' USING ERRCODE = '23001';
      END IF;
      IF OLD.statut = 'valide' AND NOT (NEW.statut = 'brouillon' AND coalesce(current_setting('edutrack.reouverture', true), '') = 'on') THEN
        -- coalesce : un drapeau jamais pose renvoie NULL, et NOT (... AND NULL) laisserait PASSER la reouverture
        RAISE EXCEPTION 'observation validee : lecture seule (reouverture motivee et autorisee requise)' USING ERRCODE = '23001';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER observations_garde_ligne BEFORE UPDATE OR DELETE ON observations FOR EACH ROW EXECUTE FUNCTION observations_garde();
    CREATE TRIGGER observations_garde_truncate BEFORE TRUNCATE ON observations FOR EACH STATEMENT EXECUTE FUNCTION observations_garde();

    CREATE FUNCTION observation_journal_immuable() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'journal d''observation en ajout seul' USING ERRCODE = '23001';
    END $$;
    CREATE TRIGGER observation_etats_immuable BEFORE UPDATE OR DELETE ON observation_etats FOR EACH ROW EXECUTE FUNCTION observation_journal_immuable();
    CREATE TRIGGER observation_etats_immuable_t BEFORE TRUNCATE ON observation_etats FOR EACH STATEMENT EXECUTE FUNCTION observation_journal_immuable();
    CREATE TRIGGER observation_evenements_immuable BEFORE UPDATE OR DELETE ON observation_evenements FOR EACH ROW EXECUTE FUNCTION observation_journal_immuable();
    CREATE TRIGGER observation_evenements_immuable_t BEFORE TRUNCATE ON observation_evenements FOR EACH STATEMENT EXECUTE FUNCTION observation_journal_immuable();
    REVOKE ALL ON FUNCTION observations_garde() FROM PUBLIC;
    REVOKE ALL ON FUNCTION observation_journal_immuable() FROM PUBLIC;

    -- ------------------------------------------------------------------ RLS
    ALTER TABLE observations ENABLE ROW LEVEL SECURITY;
    ALTER TABLE observations FORCE ROW LEVEL SECURITY;
    -- LECTURE : l'auteur, OU (direction pedagogique / cellule centrale ET unite dans le perimetre de l'appelant).
    -- Policy de SELECT DISTINCTE des policies d'ecriture (une policy FOR ALL du proprietaire fuiterait par la vue, migration 8).
    CREATE POLICY observations_select ON observations FOR SELECT USING (
      evaluateur_id = app_current_user_id()
      OR (unit_id = ANY (app_current_unit_ids())
          AND EXISTS (SELECT 1 FROM user_roles r
                       WHERE r.user_id = app_current_user_id() AND r.role IN ('direction_pedagogique', 'cellule_centrale')))
    );
    CREATE POLICY observations_insert ON observations FOR INSERT TO edutrack_schema_owner WITH CHECK (true);
    CREATE POLICY observations_update ON observations FOR UPDATE TO edutrack_schema_owner USING (true) WITH CHECK (true);

    ALTER TABLE observation_etats ENABLE ROW LEVEL SECURITY;
    ALTER TABLE observation_etats FORCE ROW LEVEL SECURITY;
    CREATE POLICY etats_insert ON observation_etats FOR INSERT TO edutrack_schema_owner WITH CHECK (true);
    ALTER TABLE observation_evenements ENABLE ROW LEVEL SECURITY;
    ALTER TABLE observation_evenements FORCE ROW LEVEL SECURITY;
    CREATE POLICY evenements_insert ON observation_evenements FOR INSERT TO edutrack_schema_owner WITH CHECK (true);
    -- lecture reservee au proprietaire (fonctions) ; AUCUNE vue n'expose ces deux tables a app_role
    CREATE POLICY evenements_select_proprietaire ON observation_evenements FOR SELECT TO edutrack_schema_owner USING (true);

    -- ------------------------------------------------------------------ vue (seul acces d'app_role)
    CREATE VIEW v_observations AS
      SELECT o.id, o.evaluateur_id, o.unit_id, o.class_id, o.teacher_id, o.discipline, o.mode, o.statut, o.referentiel_version_id,
             o.revision, o.date_seance, o.horaire, o.duree_prevue_s, o.objet, o.effectif_present, o.duree_seance_s, o.temps_actif_s,
             o.temps_mort_s, o.engages_1, o.engages_2, o.engages_3, o.reussites_sortie, o.mesures, o.notes, o.positionnement, o.faits,
             o.resultat, o.saisie_le, o.maj_le, o.valide_le, o.valide_par, o.delai_positionnement_h, o.hors_delai,
             coalesce((SELECT e.type = 'demande_reouverture'
                         FROM observation_evenements e
                        WHERE e.observation_id = o.id AND e.type IN ('demande_reouverture', 'reouverture_autorisee', 'reouverture_refusee')
                        ORDER BY e.seq DESC LIMIT 1), false) AS reouverture_demandee
      FROM observations o;
    GRANT SELECT ON v_observations TO app_role;
  `);

  pgm.sql(`
    -- ------------------------------------------------------------------ fonctions (SECURITY DEFINER, search_path vide)
    CREATE FUNCTION create_observation(p_id uuid, p_class_id uuid, p_teacher_id uuid, p_discipline text, p_mode text, p_date_seance date)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      uid uuid := public.app_current_user_id();
      v_unit uuid;
      v_version uuid;
      o public.observations%ROWTYPE;
    BEGIN
      IF uid IS NULL THEN RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501'; END IF;
      -- referentiel : « directeur pedagogique, coordinateur disciplinaire ou inspecteur interne » (directeur de projet, 04/12/2026)
      IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = uid AND role IN ('evaluateur', 'direction_pedagogique')) THEN
        RAISE EXCEPTION 'role evaluateur ou direction pedagogique requis' USING ERRCODE = '42501';
      END IF;
      IF p_mode NOT IN ${MODES} THEN RAISE EXCEPTION 'mode de saisie invalide : %', p_mode USING ERRCODE = '22023'; END IF;
      -- la classe doit etre dans le perimetre d'unites de l'appelant ; l'unite est LUE de la classe, jamais fournie
      SELECT unit_id INTO v_unit FROM public.classes WHERE id = p_class_id AND unit_id = ANY (public.app_current_unit_ids());
      IF v_unit IS NULL THEN RAISE EXCEPTION 'classe hors perimetre' USING ERRCODE = '42501'; END IF;
      IF NOT EXISTS (SELECT 1 FROM public.teacher_assignments WHERE teacher_id = p_teacher_id AND class_id = p_class_id AND discipline = p_discipline) THEN
        RAISE EXCEPTION 'aucune affectation pour cet enseignant, cette classe et cette discipline' USING ERRCODE = '22023';
      END IF;
      SELECT id INTO v_version FROM public.observation_referentiel_versions ORDER BY publie_le DESC, code DESC LIMIT 1;
      IF v_version IS NULL THEN RAISE EXCEPTION 'aucun referentiel d''observation publie' USING ERRCODE = 'P0002'; END IF;

      INSERT INTO public.observations (id, evaluateur_id, unit_id, class_id, teacher_id, discipline, mode, referentiel_version_id, date_seance)
      VALUES (p_id, uid, v_unit, p_class_id, p_teacher_id, p_discipline, p_mode, v_version, p_date_seance)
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

    -- ecriture continue : whitelist de cles (une cle inconnue est REFUSEE, pas ignoree : une faute de frappe perdrait une saisie)
    CREATE FUNCTION save_observation(p_id uuid, p_base_revision int, p_patch jsonb)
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
        RAISE EXCEPTION 'conflit de revision' USING ERRCODE = '40001', DETAIL = 'revision courante ' || o.revision;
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

    -- soumission : controles de coherence (re-verifies ici, apres le serveur), instantanes, validation, audit
    CREATE FUNCTION submit_observation(p_id uuid, p_base_revision int, p_resultat jsonb)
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
        RAISE EXCEPTION 'conflit de revision' USING ERRCODE = '40001', DETAIL = 'revision courante ' || o.revision;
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

    -- reouverture, etape 1 : demande MOTIVEE de l'auteur
    CREATE FUNCTION request_observation_reopening(p_id uuid, p_motif text)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      uid uuid := public.app_current_user_id();
      o public.observations%ROWTYPE;
    BEGIN
      IF uid IS NULL THEN RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501'; END IF;
      IF p_motif IS NULL OR btrim(p_motif) = '' THEN RAISE EXCEPTION 'motif requis' USING ERRCODE = '22023'; END IF;
      SELECT * INTO o FROM public.observations WHERE id = p_id AND evaluateur_id = uid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'observation inaccessible' USING ERRCODE = '42501'; END IF;
      IF o.statut <> 'valide' THEN RAISE EXCEPTION 'seule une observation validee se reouvre' USING ERRCODE = '55006'; END IF;
      IF coalesce((SELECT e.type FROM public.observation_evenements e
                    WHERE e.observation_id = o.id AND e.type IN ('demande_reouverture', 'reouverture_autorisee', 'reouverture_refusee')
                    ORDER BY e.seq DESC LIMIT 1), '') = 'demande_reouverture' THEN
        RAISE EXCEPTION 'une demande est deja en attente' USING ERRCODE = '55006';
      END IF;
      INSERT INTO public.observation_evenements (observation_id, type, acteur_id, motif) VALUES (o.id, 'demande_reouverture', uid, btrim(p_motif));
      RETURN jsonb_build_object('id', o.id, 'demande', true);
    END $$;

    -- reouverture, etape 2 : AUTORISATION par un autre utilisateur habilite (direction pedagogique / cellule centrale, unite dans son perimetre)
    CREATE FUNCTION decide_observation_reopening(p_id uuid, p_autorise boolean, p_commentaire text DEFAULT NULL)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      uid uuid := public.app_current_user_id();
      o public.observations%ROWTYPE;
    BEGIN
      IF uid IS NULL THEN RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501'; END IF;
      IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = uid AND role IN ('direction_pedagogique', 'cellule_centrale')) THEN
        RAISE EXCEPTION 'habilitation requise' USING ERRCODE = '42501';
      END IF;
      SELECT * INTO o FROM public.observations WHERE id = p_id AND unit_id = ANY (public.app_current_unit_ids()) FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'observation inaccessible' USING ERRCODE = '42501'; END IF;
      IF o.evaluateur_id = uid THEN RAISE EXCEPTION 'l''auteur ne peut pas autoriser la reouverture de sa propre observation' USING ERRCODE = '42501'; END IF;
      IF o.statut <> 'valide' THEN RAISE EXCEPTION 'observation non validee' USING ERRCODE = '55006'; END IF;
      IF coalesce((SELECT e.type FROM public.observation_evenements e
                    WHERE e.observation_id = o.id AND e.type IN ('demande_reouverture', 'reouverture_autorisee', 'reouverture_refusee')
                    ORDER BY e.seq DESC LIMIT 1), '') <> 'demande_reouverture' THEN
        RAISE EXCEPTION 'aucune demande en attente' USING ERRCODE = '55006';
      END IF;
      IF NOT p_autorise THEN
        INSERT INTO public.observation_evenements (observation_id, type, acteur_id, motif) VALUES (o.id, 'reouverture_refusee', uid, p_commentaire);
        RETURN jsonb_build_object('id', o.id, 'statut', o.statut, 'autorise', false);
      END IF;
      INSERT INTO public.observation_etats (observation_id, cause, revision, instantane) VALUES (o.id, 'reouverture', o.revision, to_jsonb(o));
      PERFORM set_config('edutrack.reouverture', 'on', true);
      UPDATE public.observations SET statut = 'brouillon', valide_le = NULL, valide_par = NULL, resultat = NULL, delai_positionnement_h = NULL,
             hors_delai = NULL, revision = revision + 1, maj_le = now()
       WHERE id = o.id RETURNING * INTO o;
      PERFORM set_config('edutrack.reouverture', 'off', true);
      INSERT INTO public.observation_evenements (observation_id, type, acteur_id, motif) VALUES (o.id, 'reouverture_autorisee', uid, p_commentaire);
      RETURN jsonb_build_object('id', o.id, 'statut', o.statut, 'revision', o.revision, 'autorise', true);
    END $$;

    REVOKE ALL ON FUNCTION create_observation(uuid, uuid, uuid, text, text, date) FROM PUBLIC;
    REVOKE ALL ON FUNCTION save_observation(uuid, int, jsonb) FROM PUBLIC;
    REVOKE ALL ON FUNCTION submit_observation(uuid, int, jsonb) FROM PUBLIC;
    REVOKE ALL ON FUNCTION request_observation_reopening(uuid, text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION decide_observation_reopening(uuid, boolean, text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION create_observation(uuid, uuid, uuid, text, text, date) TO app_role;
    GRANT EXECUTE ON FUNCTION save_observation(uuid, int, jsonb) TO app_role;
    GRANT EXECUTE ON FUNCTION submit_observation(uuid, int, jsonb) TO app_role;
    GRANT EXECUTE ON FUNCTION request_observation_reopening(uuid, text) TO app_role;
    GRANT EXECUTE ON FUNCTION decide_observation_reopening(uuid, boolean, text) TO app_role;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    REVOKE SELECT ON v_observations FROM app_role;
    DROP VIEW IF EXISTS v_observations;
    DROP FUNCTION IF EXISTS decide_observation_reopening(uuid, boolean, text);
    DROP FUNCTION IF EXISTS request_observation_reopening(uuid, text);
    DROP FUNCTION IF EXISTS submit_observation(uuid, int, jsonb);
    DROP FUNCTION IF EXISTS save_observation(uuid, int, jsonb);
    DROP FUNCTION IF EXISTS create_observation(uuid, uuid, uuid, text, text, date);
    DROP TABLE IF EXISTS observation_evenements;
    DROP TABLE IF EXISTS observation_etats;
    DROP TABLE IF EXISTS observations;
    DROP FUNCTION IF EXISTS observation_journal_immuable();
    DROP FUNCTION IF EXISTS observations_garde();
    DELETE FROM user_roles WHERE role IN ('evaluateur', 'direction_pedagogique', 'cellule_centrale');
    ALTER TABLE user_roles DROP CONSTRAINT user_roles_role_check;
    ALTER TABLE user_roles ADD CONSTRAINT user_roles_role_check CHECK (role IN ('admin_fonctionnel_central'));
  `);
};
