-- Amorcage de import_unit_aliases (module A) - 13 unites x 3 orthographes, UNE LIGNE
-- EXPLICITE CHACUNE (aucune deduction) :
--   canevas            : colonne code_etablissement du canevas envoye aux directeurs
--                        (valeurs fournies par le directeur de projet le 03/12/2026 :
--                        sans accent, ELJADIDA colle, motif ECOLE <VILLE>_<CYCLE>)
--   dim_classes        : dim_classes.etablissement (docs/phase7/dossier-premier-chargement-reel.md)
--   dim_etablissement  : dim_etablissement.code_etablissement (accents ECOLE et LYCEE)
-- A executer APRES l'insertion des 13 unites dans units (units est vide apres les
-- migrations). Idempotent. ECHOUE BRUYAMMENT si une unite manque ou si une orthographe
-- existe deja pour une AUTRE unite. SQL pur (psql et client pg).
DO $seed$
DECLARE
  r record;
  v_unit uuid;
  v_absentes text[] := '{}';
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('BENGUERIR-PRIMAIRE', 'canevas', 'ECOLE BENGUERIR_PRIMAIRE'),
    ('BENGUERIR-PRIMAIRE', 'dim_classes', 'ECOLE_BENGUERIR_PRIMAIRE'),
    ('BENGUERIR-PRIMAIRE', 'dim_etablissement', 'ÉCOLE BENGUERIR_PRIMAIRE'),
    ('BENGUERIR-COLLEGE', 'canevas', 'ECOLE BENGUERIR_COLLEGE'),
    ('BENGUERIR-COLLEGE', 'dim_classes', 'ECOLE_BENGUERIR_COLLEGE'),
    ('BENGUERIR-COLLEGE', 'dim_etablissement', 'ÉCOLE BENGUERIR_COLLEGE'),
    ('BENGUERIR-LYCEE', 'canevas', 'ECOLE BENGUERIR_LYCEE'),
    ('BENGUERIR-LYCEE', 'dim_classes', 'ECOLE_BENGUERIR_LYCEE'),
    ('BENGUERIR-LYCEE', 'dim_etablissement', 'ÉCOLE BENGUERIR_LYCÉE'),
    ('EL_JADIDA-PRIMAIRE', 'canevas', 'ECOLE ELJADIDA_PRIMAIRE'),
    ('EL_JADIDA-PRIMAIRE', 'dim_classes', 'ECOLE_ELJADIDA_PRIMAIRE'),
    ('EL_JADIDA-PRIMAIRE', 'dim_etablissement', 'ÉCOLE ELJADIDA_PRIMAIRE'),
    ('KHOURIBGA-COLLEGE', 'canevas', 'ECOLE KHOURIBGA_COLLEGE'),
    ('KHOURIBGA-COLLEGE', 'dim_classes', 'ECOLE_KHOURIBGA_COLLEGE'),
    ('KHOURIBGA-COLLEGE', 'dim_etablissement', 'ÉCOLE KHOURIBGA_COLLEGE'),
    ('KHOURIBGA-LYCEE', 'canevas', 'ECOLE KHOURIBGA_LYCEE'),
    ('KHOURIBGA-LYCEE', 'dim_classes', 'ECOLE_KHOURIBGA_LYCEE'),
    ('KHOURIBGA-LYCEE', 'dim_etablissement', 'ÉCOLE KHOURIBGA_LYCÉE'),
    ('LAAYOUNE-PRIMAIRE', 'canevas', 'ECOLE LAAYOUNE_PRIMAIRE'),
    ('LAAYOUNE-PRIMAIRE', 'dim_classes', 'ECOLE_LAAYOUNE_PRIMAIRE'),
    ('LAAYOUNE-PRIMAIRE', 'dim_etablissement', 'ÉCOLE LAAYOUNE_PRIMAIRE'),
    ('SAFI-PRIMAIRE', 'canevas', 'ECOLE SAFI_PRIMAIRE'),
    ('SAFI-PRIMAIRE', 'dim_classes', 'ECOLE_SAFI_PRIMAIRE'),
    ('SAFI-PRIMAIRE', 'dim_etablissement', 'ÉCOLE SAFI_PRIMAIRE'),
    ('SAFI-COLLEGE', 'canevas', 'ECOLE SAFI_COLLEGE'),
    ('SAFI-COLLEGE', 'dim_classes', 'ECOLE_SAFI_COLLEGE'),
    ('SAFI-COLLEGE', 'dim_etablissement', 'ÉCOLE SAFI_COLLEGE'),
    ('SAFI-LYCEE', 'canevas', 'ECOLE SAFI_LYCEE'),
    ('SAFI-LYCEE', 'dim_classes', 'ECOLE_SAFI_LYCEE'),
    ('SAFI-LYCEE', 'dim_etablissement', 'ÉCOLE SAFI_LYCÉE'),
    ('YOUSSOUFIA-PRIMAIRE', 'canevas', 'ECOLE YOUSSOUFIA_PRIMAIRE'),
    ('YOUSSOUFIA-PRIMAIRE', 'dim_classes', 'ECOLE_YOUSSOUFIA_PRIMAIRE'),
    ('YOUSSOUFIA-PRIMAIRE', 'dim_etablissement', 'ÉCOLE YOUSSOUFIA_PRIMAIRE'),
    ('YOUSSOUFIA-COLLEGE', 'canevas', 'ECOLE YOUSSOUFIA_COLLEGE'),
    ('YOUSSOUFIA-COLLEGE', 'dim_classes', 'ECOLE_YOUSSOUFIA_COLLEGE'),
    ('YOUSSOUFIA-COLLEGE', 'dim_etablissement', 'ÉCOLE YOUSSOUFIA_COLLEGE'),
    ('YOUSSOUFIA-LYCEE', 'canevas', 'ECOLE YOUSSOUFIA_LYCEE'),
    ('YOUSSOUFIA-LYCEE', 'dim_classes', 'ECOLE_YOUSSOUFIA_LYCEE'),
    ('YOUSSOUFIA-LYCEE', 'dim_etablissement', 'ÉCOLE YOUSSOUFIA_LYCÉE')
  ) AS t(unit_code, source, raw)
  LOOP
    SELECT id INTO v_unit FROM public.units WHERE code = r.unit_code;
    IF v_unit IS NULL THEN
      IF NOT (r.unit_code = ANY (v_absentes)) THEN v_absentes := v_absentes || r.unit_code; END IF;
      CONTINUE;
    END IF;
    INSERT INTO public.import_unit_aliases (alias_raw, unit_id, source)
    VALUES (r.raw, v_unit, r.source)
    ON CONFLICT (alias_raw) DO NOTHING;
    IF NOT EXISTS (SELECT 1 FROM public.import_unit_aliases WHERE alias_raw = r.raw AND unit_id = v_unit) THEN
      RAISE EXCEPTION 'orthographe % deja affectee a une autre unite que %', r.raw, r.unit_code;
    END IF;
  END LOOP;
  IF cardinality(v_absentes) > 0 THEN
    RAISE EXCEPTION 'unites absentes de units (inserer les 13 unites avant l''amorcage) : %', v_absentes;
  END IF;
END
$seed$;
