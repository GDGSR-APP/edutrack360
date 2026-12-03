/*
 * Module A (import du canevas d'affectations) : correspondance entre le libelle
 * d'unite des fichiers de directeurs (colonne code_etablissement du canevas,
 * motif "ECOLE <VILLE>_<CYCLE>") et units.id.
 *
 * PROPRE AU MODULE A. Distincte de source_unit_mappings, qui appartient a l'ETL
 * (etl_loader_owner, source -> applicatif) et n'est ni lue ni ecrite ici.
 * Decision du directeur de projet du 03/12/2026 (docs/phase0/controles-en-attente.md,
 * "Trois (en fait quatre) orthographes").
 *
 * - Donnee EXPLICITE : une ligne par orthographe reconnue (canevas, dim_classes,
 *   dim_etablissement), jamais une deduction. Le jeu de donnees n'est PAS dans cette
 *   migration (units est vide a ce stade en production) : infra/seeds/import-unit-aliases.sql.
 * - alias_key = normalisation purement TYPOGRAPHIQUE (casse, accents, espaces
 *   insecables/de largeur nulle, separateurs espace/souligne/tiret). Elle ne rapproche
 *   jamais deux mots differents : ELJADIDA et EL_JADIDA restent distincts.
 * - Aucune correspondance approchee : libelle inconnu => NULL.
 * - resolve_import_unit() : un libelle d'une unite HORS du perimetre de l'appelant
 *   renvoie EXACTEMENT la meme valeur (NULL) qu'un libelle inconnu - un directeur ne
 *   peut pas sonder le reseau.
 * - Aucun GRANT table a personne (A1) : app_role n'a qu'EXECUTE sur resolve_import_unit.
 *   normalize_unit_label n'est PAS expose.
 */

exports.up = (pgm) => {
  pgm.sql(`
    CREATE FUNCTION normalize_unit_label(p_label text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
      SELECT nullif(
        trim(both '_' from regexp_replace(
          upper(translate(
            p_label,
            'àâäçéèêëîïôöùûüÿÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ',
            'aaaceeeeiioouuuyAAACEEEEIIOOUUUY'
          )),
          '[\\s\\u00A0\\u00AD\\u1680\\u2000-\\u200F\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF_\\u2010-\\u2015-]+',
          '_',
          'g'
        )),
        ''
      )
    $$;

    CREATE TABLE import_unit_aliases (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      alias_raw text NOT NULL UNIQUE,
      alias_key text GENERATED ALWAYS AS (normalize_unit_label(alias_raw)) STORED,
      unit_id uuid NOT NULL REFERENCES units(id),
      source text NOT NULL CHECK (source IN ('canevas', 'dim_classes', 'dim_etablissement')),
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT import_unit_aliases_key_not_empty CHECK (alias_key IS NOT NULL AND alias_key <> '')
    );
    CREATE INDEX import_unit_aliases_key_idx ON import_unit_aliases (alias_key);

    -- Une cle normalisee ne doit jamais designer deux unites : sinon la resolution serait ambigue.
    CREATE FUNCTION import_unit_aliases_check_key() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM public.import_unit_aliases o
        WHERE o.alias_key = NEW.alias_key AND o.unit_id <> NEW.unit_id
      ) THEN
        RAISE EXCEPTION 'alias_key % designerait deux unites differentes', NEW.alias_key;
      END IF;
      RETURN NULL;
    END;
    $$;
    CREATE CONSTRAINT TRIGGER import_unit_aliases_key_unique_unit
      AFTER INSERT OR UPDATE ON import_unit_aliases
      FOR EACH ROW EXECUTE FUNCTION import_unit_aliases_check_key();

    CREATE FUNCTION resolve_import_unit(p_label text) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path = ''
    AS $$
    DECLARE
      v_key text;
      v_units uuid[];
      v_scope uuid[];
    BEGIN
      -- Perimetre evalue EN PREMIER, avant toute recherche : si le contexte est invalide,
      -- l'erreur est la meme pour tout libelle (connu, inconnu, hors perimetre) et ne
      -- peut donc pas servir a sonder l'existence d'une unite.
      v_scope := public.app_current_unit_ids();
      v_key := public.normalize_unit_label(p_label);
      IF v_key IS NULL THEN
        RETURN NULL;
      END IF;
      SELECT array_agg(DISTINCT unit_id) INTO v_units
      FROM public.import_unit_aliases WHERE alias_key = v_key;
      -- inconnu OU ambigu => NULL ; hors perimetre => NULL, valeur IDENTIQUE
      IF v_units IS NULL OR cardinality(v_units) <> 1 THEN
        RETURN NULL;
      END IF;
      IF v_units[1] = ANY (v_scope) THEN
        RETURN v_units[1];
      END IF;
      RETURN NULL;
    END;
    $$;

    -- RLS forcee (meta-rls-coverage : toute table portant unit_id). Aucune politique pour
    -- app_role (qui n'a de toute facon aucun GRANT) : la seule lecture possible est celle de
    -- resolve_import_unit, SECURITY DEFINER execute en edutrack_schema_owner, d'ou la
    -- politique limitee a ce role. Le perimetre est applique DANS la fonction, pas ici.
    ALTER TABLE import_unit_aliases ENABLE ROW LEVEL SECURITY;
    ALTER TABLE import_unit_aliases FORCE ROW LEVEL SECURITY;
    CREATE POLICY resolver_read ON import_unit_aliases FOR SELECT TO edutrack_schema_owner USING (true);

    REVOKE ALL ON TABLE import_unit_aliases FROM PUBLIC;
    REVOKE ALL ON FUNCTION normalize_unit_label(text) FROM PUBLIC;
    REVOKE ALL ON FUNCTION import_unit_aliases_check_key() FROM PUBLIC;
    REVOKE ALL ON FUNCTION resolve_import_unit(text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION resolve_import_unit(text) TO app_role;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    REVOKE EXECUTE ON FUNCTION resolve_import_unit(text) FROM app_role;
    DROP FUNCTION IF EXISTS resolve_import_unit(text);
    DROP TABLE IF EXISTS import_unit_aliases;
    DROP FUNCTION IF EXISTS import_unit_aliases_check_key();
    DROP FUNCTION IF EXISTS normalize_unit_label(text);
  `);
};
