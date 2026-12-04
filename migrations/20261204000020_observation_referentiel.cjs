/*
 * Module observation : REFERENTIEL VERSIONNE (referentiel de metier d'enseignement GDGSR, transmis le 01/12/2026).
 * Demande du directeur de projet : « les descripteurs viennent de la base, parametres et versionnes ; rien de code en dur
 * dans l'interface ». Tout ce que le moteur de calcul (src/observation/calcul.ts) et l'ecran lisent est ici :
 * indicateurs, poids, criticite, descripteurs des 4 niveaux, illustrations, classes, seuils, conditions, parametres.
 *
 * Versionnage : une version est un jeu de lignes IMMUABLE (triggers : jamais de UPDATE, DELETE ni TRUNCATE, pas meme pour
 * le superutilisateur - le nettoyage des tests contourne par session_replication_role). Un changement du referentiel est
 * une NOUVELLE version ; les observations futures la citeront, les passees gardent la leur.
 *
 * Droits (A1) : app_role n'a AUCUN grant de table ; il lit par get_observation_referentiel() (SECURITY DEFINER, search_path
 * vide, utilisateur authentifie requis). La publication d'une version (publish_observation_referentiel) n'est PAS accordee a
 * app_role : c'est un acte d'administration, execute par le proprietaire du schema (script ou migration).
 * Les tables n'ont pas de unit_id : le referentiel est le meme pour toutes les unites (principe de genericite, section 4).
 */

const TABLES = [
  "observation_referentiel_versions",
  "observation_niveaux",
  "observation_domaines",
  "observation_indicateurs",
  "observation_descripteurs",
  "observation_illustrations",
  "observation_classes",
  "observation_parametres",
  "observation_mesures",
  "observation_mesure_options",
];

exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE observation_referentiel_versions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code text NOT NULL UNIQUE CHECK (code <> ''),
      libelle text NOT NULL,
      date_effet date,
      source text NOT NULL,
      document_sha256 text,
      publie_le timestamptz NOT NULL DEFAULT now(),
      -- grandeurs citees par un « Mode de mesure » sans procedure de saisie definie : a arbitrer, jamais estimees
      lacunes_mesures jsonb NOT NULL DEFAULT '[]'::jsonb
    );
    CREATE TABLE observation_niveaux (
      version_id uuid NOT NULL REFERENCES observation_referentiel_versions(id),
      niveau int NOT NULL CHECK (niveau BETWEEN 1 AND 4),
      libelle text NOT NULL,
      points int NOT NULL,
      seuil_exigence boolean NOT NULL DEFAULT false,
      PRIMARY KEY (version_id, niveau)
    );
    CREATE TABLE observation_domaines (
      version_id uuid NOT NULL REFERENCES observation_referentiel_versions(id),
      code text NOT NULL,
      libelle text NOT NULL,
      poids int NOT NULL CHECK (poids > 0),
      position int NOT NULL,
      PRIMARY KEY (version_id, code)
    );
    CREATE TABLE observation_indicateurs (
      version_id uuid NOT NULL,
      code text NOT NULL,
      domaine_code text NOT NULL,
      libelle text NOT NULL,
      poids int NOT NULL CHECK (poids > 0),
      critique boolean NOT NULL DEFAULT false,
      definition text,
      mode_mesure text,
      position int NOT NULL,
      PRIMARY KEY (version_id, code),
      FOREIGN KEY (version_id, domaine_code) REFERENCES observation_domaines(version_id, code)
    );
    CREATE TABLE observation_descripteurs (
      version_id uuid NOT NULL,
      indicateur_code text NOT NULL,
      niveau int NOT NULL CHECK (niveau BETWEEN 1 AND 4),
      texte text NOT NULL CHECK (texte <> ''),
      PRIMARY KEY (version_id, indicateur_code, niveau),
      FOREIGN KEY (version_id, indicateur_code) REFERENCES observation_indicateurs(version_id, code)
    );
    CREATE TABLE observation_illustrations (
      version_id uuid NOT NULL,
      indicateur_code text NOT NULL,
      discipline text NOT NULL,
      texte text NOT NULL CHECK (texte <> ''),
      PRIMARY KEY (version_id, indicateur_code, discipline),
      FOREIGN KEY (version_id, indicateur_code) REFERENCES observation_indicateurs(version_id, code)
    );
    -- Mesures de la seance (lexique, section 8) : ce que l'evaluateur releve, en face de l'indicateur qu'elle sert.
    -- Meme definition pour les deux modes de saisie (direct / differe) : les mesures stockees sont identiques.
    CREATE TABLE observation_mesures (
      version_id uuid NOT NULL,
      code text NOT NULL,
      libelle text NOT NULL,
      type text NOT NULL CHECK (type IN ('duree', 'compteur', 'liste', 'ratio', 'ratio_effectif', 'releves', 'case')),
      indicateur_code text NOT NULL,
      stockage text NOT NULL CHECK (stockage IN ('colonne', 'json')),
      definition text,
      a_confirmer text,
      bornes jsonb,
      nombre int,
      position int NOT NULL,
      PRIMARY KEY (version_id, code),
      FOREIGN KEY (version_id, indicateur_code) REFERENCES observation_indicateurs(version_id, code)
    );
    CREATE TABLE observation_mesure_options (
      version_id uuid NOT NULL,
      mesure_code text NOT NULL,
      code text NOT NULL,
      libelle text NOT NULL,
      position int NOT NULL,
      PRIMARY KEY (version_id, mesure_code, code),
      FOREIGN KEY (version_id, mesure_code) REFERENCES observation_mesures(version_id, code)
    );
    -- Regle de decision (section 11) EN DONNEES : score minimum + conditions complementaires, verifiees en cascade.
    CREATE TABLE observation_classes (
      version_id uuid NOT NULL REFERENCES observation_referentiel_versions(id),
      code text NOT NULL,
      libelle text NOT NULL,
      score_min numeric(5,1) NOT NULL CHECK (score_min BETWEEN 0 AND 100),
      niveau_min int CHECK (niveau_min BETWEEN 1 AND 4),
      max_niveau1_non_critiques int CHECK (max_niveau1_non_critiques >= 0),
      position int NOT NULL,
      PRIMARY KEY (version_id, code)
    );
    CREATE TABLE observation_parametres (
      version_id uuid PRIMARY KEY REFERENCES observation_referentiel_versions(id),
      max_no int NOT NULL CHECK (max_no >= 0),
      critique_niveau1_bloquant boolean NOT NULL,
      nb_niveau1_bloquant int NOT NULL CHECK (nb_niveau1_bloquant >= 1),
      decimales int NOT NULL CHECK (decimales BETWEEN 0 AND 3),
      -- NON ARBITRE : le document dit 2 (section 10) et 3 (section 12). NULL tant que le directeur n'a pas tranche.
      observations_annuelles_minimum int
    );

    CREATE FUNCTION observation_referentiel_immuable() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'une version du referentiel d''observation est immuable : publier une NOUVELLE version'
        USING ERRCODE = '23001';
    END $$;
  `);
  for (const t of TABLES) {
    pgm.sql(`
      CREATE TRIGGER ${t}_immuable_ligne BEFORE UPDATE OR DELETE ON ${t} FOR EACH ROW EXECUTE FUNCTION observation_referentiel_immuable();
      CREATE TRIGGER ${t}_immuable_truncate BEFORE TRUNCATE ON ${t} FOR EACH STATEMENT EXECUTE FUNCTION observation_referentiel_immuable();
      REVOKE ALL ON TABLE ${t} FROM PUBLIC;
    `);
  }

  pgm.sql(`
    -- Publication d'une version (jsonb de la forme de docs/referentiel/referentiel-gdgsr-v1.json). Executee par le proprietaire
    -- du schema, JAMAIS par app_role. Controles d'integrite : une version incoherente n'est pas publiee.
    CREATE FUNCTION publish_observation_referentiel(p_doc jsonb) RETURNS uuid
    LANGUAGE plpgsql SET search_path = ''
    AS $$
    DECLARE
      v_id uuid := gen_random_uuid();
      v_total int;
      v_ind record;
    BEGIN
      IF p_doc IS NULL OR jsonb_typeof(p_doc) <> 'object' THEN
        RAISE EXCEPTION 'document de referentiel invalide';
      END IF;
      INSERT INTO public.observation_referentiel_versions (id, code, libelle, date_effet, source, document_sha256, lacunes_mesures)
      SELECT v_id, x.code, x.libelle, x.date_effet, x.source, x.document_sha256, coalesce(p_doc->'lacunes_mesures', '[]'::jsonb)
      FROM jsonb_to_record(p_doc->'version') AS x(code text, libelle text, date_effet date, source text, document_sha256 text);

      INSERT INTO public.observation_niveaux (version_id, niveau, libelle, points, seuil_exigence)
      SELECT v_id, x.niveau, x.libelle, x.points, coalesce(x.seuil_exigence, false)
      FROM jsonb_to_recordset(p_doc->'niveaux') AS x(niveau int, libelle text, points int, seuil_exigence boolean);

      INSERT INTO public.observation_domaines (version_id, code, libelle, poids, position)
      SELECT v_id, x.code, x.libelle, x.poids, x.position
      FROM jsonb_to_recordset(p_doc->'domaines') AS x(code text, libelle text, poids int, position int);

      INSERT INTO public.observation_indicateurs (version_id, code, domaine_code, libelle, poids, critique, definition, mode_mesure, position)
      SELECT v_id, x.code, x.domaine, x.libelle, x.poids, coalesce(x.critique, false), x.definition, x.mode_mesure, x.position
      FROM jsonb_to_recordset(p_doc->'indicateurs') AS x(code text, domaine text, libelle text, poids int, critique boolean,
                                                         definition text, mode_mesure text, position int);

      INSERT INTO public.observation_descripteurs (version_id, indicateur_code, niveau, texte)
      SELECT v_id, i->>'code', d.key::int, d.value
      FROM jsonb_array_elements(p_doc->'indicateurs') AS i, jsonb_each_text(i->'descripteurs') AS d;

      INSERT INTO public.observation_illustrations (version_id, indicateur_code, discipline, texte)
      SELECT v_id, i->>'code', d.key, d.value
      FROM jsonb_array_elements(p_doc->'indicateurs') AS i, jsonb_each_text(coalesce(i->'illustrations', '{}'::jsonb)) AS d;

      INSERT INTO public.observation_mesures (version_id, code, libelle, type, indicateur_code, stockage, definition, a_confirmer, bornes, nombre, position)
      SELECT v_id, x.code, x.libelle, x.type, x.indicateur, x.stockage, x.definition, x.a_confirmer, x.bornes, x.nombre, x.position
      FROM jsonb_to_recordset(coalesce(p_doc->'mesures', '[]'::jsonb)) AS x(code text, libelle text, type text, indicateur text, stockage text,
                                                                           definition text, a_confirmer text, bornes jsonb, nombre int, position int);

      INSERT INTO public.observation_mesure_options (version_id, mesure_code, code, libelle, position)
      SELECT v_id, m->>'code', o.value->>'code', o.value->>'libelle', o.ordinality
      FROM jsonb_array_elements(coalesce(p_doc->'mesures', '[]'::jsonb)) AS m,
           jsonb_array_elements(coalesce(m->'options', '[]'::jsonb)) WITH ORDINALITY AS o(value, ordinality);

      INSERT INTO public.observation_classes (version_id, code, libelle, score_min, niveau_min, max_niveau1_non_critiques, position)
      SELECT v_id, x.code, x.libelle, x.score_min, x.niveau_min, x.max_niveau1_non_critiques, x.position
      FROM jsonb_to_recordset(p_doc->'classes') AS x(code text, libelle text, score_min numeric, niveau_min int,
                                                     max_niveau1_non_critiques int, position int);

      INSERT INTO public.observation_parametres (version_id, max_no, critique_niveau1_bloquant, nb_niveau1_bloquant, decimales,
                                                 observations_annuelles_minimum)
      SELECT v_id, x.max_no, x.critique_niveau1_bloquant, x.nb_niveau1_bloquant, x.decimales, x.observations_annuelles_minimum
      FROM jsonb_to_record(p_doc->'parametres') AS x(max_no int, critique_niveau1_bloquant boolean, nb_niveau1_bloquant int,
                                                     decimales int, observations_annuelles_minimum int);

      -- integrite : somme des poids = 100 (section 5, "Ponderation") ; poids de domaine = somme de ses indicateurs ;
      -- quatre descripteurs par indicateur ; une classe de plancher 0 (aucun score sans classe)
      SELECT coalesce(sum(poids), 0) INTO v_total FROM public.observation_indicateurs WHERE version_id = v_id;
      IF v_total <> 100 THEN
        RAISE EXCEPTION 'la somme des poids des indicateurs vaut %, pas 100', v_total;
      END IF;
      FOR v_ind IN
        SELECT d.code, d.poids, coalesce((SELECT sum(i.poids) FROM public.observation_indicateurs i
                                           WHERE i.version_id = v_id AND i.domaine_code = d.code), 0) AS somme
        FROM public.observation_domaines d WHERE d.version_id = v_id
      LOOP
        IF v_ind.poids <> v_ind.somme THEN
          RAISE EXCEPTION 'le poids du domaine % (%) differe de la somme de ses indicateurs (%)', v_ind.code, v_ind.poids, v_ind.somme;
        END IF;
      END LOOP;
      FOR v_ind IN
        SELECT i.code, (SELECT count(*) FROM public.observation_descripteurs d
                         WHERE d.version_id = v_id AND d.indicateur_code = i.code) AS n
        FROM public.observation_indicateurs i WHERE i.version_id = v_id
      LOOP
        IF v_ind.n <> 4 THEN
          RAISE EXCEPTION 'l''indicateur % a % descripteurs, 4 attendus', v_ind.code, v_ind.n;
        END IF;
      END LOOP;
      IF NOT EXISTS (SELECT 1 FROM public.observation_classes WHERE version_id = v_id AND score_min = 0) THEN
        RAISE EXCEPTION 'aucune classe de plancher 0 : un score resterait sans classe';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.observation_parametres WHERE version_id = v_id) THEN
        RAISE EXCEPTION 'parametres du referentiel absents';
      END IF;
      RETURN v_id;
    END;
    $$;

    -- Lecture pour l'application : la version demandee, ou la plus recemment publiee. Utilisateur authentifie requis.
    CREATE FUNCTION get_observation_referentiel(p_version text DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      v_id uuid;
      v_doc jsonb;
    BEGIN
      IF public.app_current_user_id() IS NULL THEN
        RAISE EXCEPTION 'acces refuse' USING ERRCODE = '42501';
      END IF;
      SELECT id INTO v_id FROM public.observation_referentiel_versions
       WHERE p_version IS NULL OR code = p_version
       ORDER BY publie_le DESC, code DESC LIMIT 1;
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

    -- fonction de trigger : EXECUTE n'est pas verifie au declenchement ; ne pas l'exposer a app_role par le defaut PUBLIC
    REVOKE ALL ON FUNCTION observation_referentiel_immuable() FROM PUBLIC;
    REVOKE ALL ON FUNCTION publish_observation_referentiel(jsonb) FROM PUBLIC;
    REVOKE ALL ON FUNCTION get_observation_referentiel(text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION get_observation_referentiel(text) TO app_role;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    REVOKE EXECUTE ON FUNCTION get_observation_referentiel(text) FROM app_role;
    DROP FUNCTION IF EXISTS get_observation_referentiel(text);
    DROP FUNCTION IF EXISTS publish_observation_referentiel(jsonb);
  `);
  for (const t of [...TABLES].reverse()) pgm.sql(`DROP TABLE IF EXISTS ${t};`);
  pgm.sql(`DROP FUNCTION IF EXISTS observation_referentiel_immuable();`);
};
