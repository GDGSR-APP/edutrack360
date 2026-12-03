-- Store de correspondance pseudonymisation (Phase 7) - CONTENEUR/BASE
-- SEPAREE de la base applicative (docs/architecture/topologie-reseau.md :
-- reseau-store uniquement, interne, sans sortie - revision du 01/12/2026 ;
-- jamais reseau-portail ; app_role n'a ni grant ni
-- route reseau vers lui). A executer UNE FOIS par un superutilisateur de
-- CE conteneur/instance, jamais contre la base applicative.
--
-- Isolation ICI = separation physique (conteneur/reseau distinct), pas
-- RLS : un seul role consomme ce store (le processus ETL), donc pas de
-- cloisonnement multi-locataire a faire respecter a l'interieur de ce
-- store lui-meme - contrairement a la base applicative, multi-unite.
--
-- code_massar EST a la fois la cle de jointure note<->eleve ET
-- l'identifiant national (confirme par le directeur de projet,
-- 2026-11-25) - c'est exactement la raison pour laquelle cette table vit
-- ICI et nulle part ailleurs. student_code (uuid aleatoire, NON
-- calculable depuis code_massar) est la seule chose qui entre dans la
-- base applicative.
--
-- Mot de passe : place via \set en ligne de commande (psql -v), jamais en
-- clair ici. Idempotent (peut etre rejoue).

SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pseudonym_store_role') AS exists \gset
\if :exists
  \echo 'pseudonym_store_role existe deja, ignore.'
\else
  CREATE ROLE pseudonym_store_role LOGIN PASSWORD :'pseudonym_store_role_password';
\endif

GRANT CREATE ON SCHEMA public TO pseudonym_store_role;

CREATE TABLE IF NOT EXISTS student_code_mapping (
  code_massar text PRIMARY KEY,
  student_code uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Idempotent sous concurrence (deux runs ETL ne doivent jamais produire
-- deux student_code pour le meme code_massar) : INSERT ... ON CONFLICT DO
-- NOTHING, puis SELECT - jamais un simple "SELECT puis INSERT si absent"
-- (fenetre de concurrence entre les deux).
CREATE OR REPLACE FUNCTION get_or_create_student_code(p_code_massar text)
RETURNS uuid
LANGUAGE plpgsql
AS $$
DECLARE
  v_student_code uuid;
BEGIN
  INSERT INTO student_code_mapping (code_massar)
  VALUES (p_code_massar)
  ON CONFLICT (code_massar) DO NOTHING;

  SELECT student_code INTO v_student_code
  FROM student_code_mapping
  WHERE code_massar = p_code_massar;

  RETURN v_student_code;
END;
$$;

ALTER TABLE student_code_mapping OWNER TO pseudonym_store_role;
ALTER FUNCTION get_or_create_student_code(text) OWNER TO pseudonym_store_role;

REVOKE ALL ON FUNCTION get_or_create_student_code(text) FROM PUBLIC;
REVOKE ALL ON TABLE student_code_mapping FROM PUBLIC;
