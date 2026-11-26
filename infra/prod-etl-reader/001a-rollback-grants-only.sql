-- Niveau A : retire tous les droits accordes au role de lecture dedie,
-- CONSERVE le role. A executer SOUS `supabase_admin` SUR LA BASE SOURCE,
-- jamais sur la base applicative - mesure par le directeur de projet le
-- 05/11/2026 : `postgres` n'est PAS superutilisateur sur cette instance
-- (rolsuper = f), seul `supabase_admin` l'est. Connexion SQL directe dans
-- le conteneur.
--
-- Verifie par execution locale (2026-11-25, conteneur PostgreSQL 15
-- jetable, topologie `postgres` non-super / `supabase_admin` super
-- reproduite) : DROP OWNED BY exige d'etre superutilisateur OU
-- proprietaire de chaque objet dont un droit est retire. `postgres`
-- lui-meme, execute directement contre ce fichier, echoue au garde-fou
-- ci-dessous (pas seulement un role de test jetable).
-- Garde-fou ci-dessous : verifie que l'executant est bien superutilisateur
-- AVANT de commencer, plutot que de decouvrir l'echec au milieu.
--
-- Ne nomme aucune colonne ni table : DROP OWNED BY retire tout ce qui a
-- ete accorde au role, quel que soit l'objet - ce script ne depend donc
-- pas de la cartographie A5.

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

      -- Verification de propriete AVANT toute suppression, pas apres.
      -- pg_class couvre tables/vues/sequences/etc. ; pg_shdepend (deptype
      -- = 'o', "owner") couvre en plus les objets sans entree pg_class
      -- directe (schemas, fonctions proprietaires au sens large). Un role
      -- etl_source_reader_role cree sans CREATE sur aucun schema ne
      -- devrait JAMAIS rien posseder - si c'est le cas, c'est un signal
      -- que quelque chose d'inattendu s'est produit, a examiner avant de
      -- continuer, pas a supprimer en passant.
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
        RAISE EXCEPTION 'etl_source_reader_role POSSEDE des objets (relations: %, autres: %) - DROP OWNED BY les SUPPRIMERAIT, pas seulement leurs droits. Inattendu pour ce role (cree sans CREATE sur aucun schema). ARRET - examiner avant de relancer ce script, ne pas forcer.', owned_relations, owned_other;
      END IF;

      EXECUTE 'DROP OWNED BY etl_source_reader_role';
      RAISE NOTICE 'Niveau A applique : droits retires, role etl_source_reader_role conserve.';
    ELSE
      RAISE NOTICE 'etl_source_reader_role n''existe pas - rien a annuler (niveau A).';
    END IF;
  END $$;

COMMIT;

-- Controle post-execution : plus aucun droit visible pour ce role.
--
-- SELECT * FROM information_schema.table_privileges WHERE grantee = 'etl_source_reader_role';
-- SELECT * FROM information_schema.column_privileges WHERE grantee = 'etl_source_reader_role';
-- SELECT * FROM information_schema.role_routine_grants WHERE grantee = 'etl_source_reader_role';
-- SELECT nspname, nspacl FROM pg_namespace WHERE nspacl::text LIKE '%etl_source_reader_role%';
