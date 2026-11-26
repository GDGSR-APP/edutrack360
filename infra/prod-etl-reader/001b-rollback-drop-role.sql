-- Niveau B : supprime le role de lecture dedie lui-meme. A executer APRES
-- 001a-rollback-grants-only.sql (ou directement - DROP ROLE echoue
-- proprement si des droits/objets subsistent, ce qui est un signal utile
-- plutot qu'une suppression silencieuse partielle), SOUS `supabase_admin`
-- SUR LA BASE SOURCE - mesure par le directeur de projet le 05/11/2026 :
-- `postgres` n'est PAS superutilisateur sur cette instance (rolsuper = f),
-- seul `supabase_admin` l'est. Connexion SQL directe dans le conteneur.

\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Ce script doit etre execute par un superutilisateur. Session actuelle : % (superutilisateur: non).', current_user;
  END IF;
END $$;

BEGIN;

  DO $$
  DECLARE
    owned_relations TEXT[];
    owned_other TEXT[];
  BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'etl_source_reader_role') THEN

      -- Meme verification que 001a-rollback-grants-only.sql (pg_class
      -- pour les relations, pg_shdepend pour le reste - schemas,
      -- fonctions proprietaires) - voir ce fichier pour le detail.
      SELECT array_agg(n.nspname || '.' || c.relname) INTO owned_relations
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_roles r ON r.oid = c.relowner
      WHERE r.rolname = 'etl_source_reader_role';

      SELECT array_agg(DISTINCT sd.classid::regclass::text || ':' || sd.objid::text) INTO owned_other
      FROM pg_shdepend sd
      JOIN pg_roles r ON r.oid = sd.refobjid
      WHERE r.rolname = 'etl_source_reader_role'
        AND sd.refclassid = 'pg_authid'::regclass
        AND sd.deptype = 'o';

      IF owned_relations IS NOT NULL OR owned_other IS NOT NULL THEN
        RAISE EXCEPTION 'etl_source_reader_role POSSEDE encore des objets (relations: %, autres: %) - DROP OWNED BY les SUPPRIMERAIT. ARRET - examiner avant de relancer.', owned_relations, owned_other;
      END IF;

      EXECUTE 'DROP OWNED BY etl_source_reader_role';
      EXECUTE 'DROP ROLE etl_source_reader_role';
      RAISE NOTICE 'Niveau B applique : role etl_source_reader_role supprime.';
    ELSE
      RAISE NOTICE 'etl_source_reader_role n''existe pas - rien a supprimer (niveau B).';
    END IF;
  END $$;

COMMIT;

-- Controle post-execution : le role n'existe plus.
--
-- SELECT * FROM pg_roles WHERE rolname = 'etl_source_reader_role';
