-- Gabarit de source, UNIQUEMENT pour verification locale de ce dossier,
-- jamais pour un autre usage. Donnees entierement synthetiques. Execute
-- comme `postgres` (non-superutilisateur depuis 000a-setup-admin-roles.sql
-- - les tables sont donc possedees par un role non-super, comme sur la
-- source reelle). Reproduit les traits mesures le 23/11/2026 sur la vraie
-- source (docs/phase0/signalement-etat-source.md) : roles anon/
-- authenticated avec des droits d'ecriture etendus, une table sans RLS,
-- une fonction SECURITY DEFINER avec EXECUTE laisse a PUBLIC par defaut,
-- des colonnes sensibles sur la meme table que les colonnes A5, et UNE
-- table avec RLS active sans politique pour le role de lecture.
--
-- CATALOGUE REEL (docs/phase7/catalogue-source.txt, directeur de projet,
-- 2026-11-26) : noms de table ET de colonne desormais reels, pas
-- synthetiques - voir les GAPS documentes en tete de 003-grants.sql.
-- Seules les colonnes effectivement accordees par 003-grants.sql sont
-- recreees ici (pas le catalogue complet) : ce gabarit teste que les
-- GRANT reels s'executent et se comportent correctement, pas une copie
-- exhaustive de la source.
--
-- code_massar EST la cle de jointure note<->eleve ET l'identifiant
-- national - les deux a la fois, pas deux colonnes distinctes. JAMAIS a
-- confondre avec `student_code` (qui, dans ce projet, designe
-- exclusivement le code OPAQUE pseudonymise de la base applicative - voir
-- docs/phase7/dossier-role-lecture-production.md, section 0). nom et
-- prenom restent des colonnes PII distinctes, qui doivent rester
-- refusees (le catalogue reel n'a PAS de colonne date de naissance sur
-- dim_eleves, contrairement a l'hypothese du gabarit precedent).
CREATE SCHEMA IF NOT EXISTS public;

CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;

-- statut_ebs/dossier_ebs/cohorte/nouveau_arrivant : liste d'exclusion
-- explicite (003-grants.sql point 7, directeur de projet 2026-11-26) -
-- recreees ici pour que le controle dedie de 004-post-check.sql (1ter)
-- soit exerce par execution reelle, pas suppose.
CREATE TABLE public.dim_eleves (
  id_eleve integer PRIMARY KEY,
  code_massar character varying NOT NULL,
  nom character varying,
  prenom character varying,
  statut_ebs boolean,
  dossier_ebs character varying,
  cohorte character varying,
  nouveau_arrivant boolean,
  created_at timestamp without time zone DEFAULT now()
);

CREATE TABLE public.notes_matieres (
  id_note integer PRIMARY KEY,
  code_massar character varying NOT NULL,
  code_matiere character varying NOT NULL,
  code_periode character varying,
  note numeric,
  note_sur numeric,
  updated_at timestamp without time zone DEFAULT now(),
  -- Ajoutees en construisant le job ETL (point 9, 003-grants.sql) :
  -- portee et rattachement, sans lesquelles aucune ligne n'est
  -- chargeable.
  annee_scolaire character varying NOT NULL,
  etablissement character varying,
  niveau character varying,
  classe character varying
);

CREATE TABLE public.notes_composantes (
  id_composante integer PRIMARY KEY,
  code_massar character varying NOT NULL,
  code_matiere character varying NOT NULL,
  note_lecture numeric,
  note_production_ecrite numeric,
  note_oral numeric,
  moyenne_composantes numeric,
  date_maj timestamp without time zone DEFAULT now()
);

CREATE TABLE public.moyennes_semestrielles_officielles (
  id_moyenne_sem integer PRIMARY KEY,
  code_massar character varying NOT NULL,
  moyenne_officielle numeric NOT NULL,
  -- Ajoutees en construisant le job ETL (point 9, 003-grants.sql) :
  -- cette table n'a PAS sa propre colonne etablissement, contrairement a
  -- notes_matieres - son unite se resout par jointure sur dim_classes.
  annee_scolaire character varying NOT NULL,
  niveau character varying NOT NULL,
  classe character varying,
  semestre character varying NOT NULL
);

-- RLS active, AUCUNE politique pour etl_source_reader_role - pour tester
-- le cas "grant correct mais rien de visible" (004, controle 2). Seules
-- id, code_massar, updated_at, etablissement sont recreees : les seules
-- colonnes de cette table accordees par 003-grants.sql (pass_threshold
-- n'existe pas reellement sur dim_classes - voir GAP en tete de
-- 003-grants.sql).
CREATE TABLE public.dim_classes (
  id integer PRIMARY KEY,
  code_massar character varying NOT NULL,
  updated_at timestamp without time zone DEFAULT now(),
  statut_ebs boolean,
  dossier_ebs character varying,
  cohorte character varying,
  nouveau_arrivant boolean,
  etablissement character varying,
  annee_scolaire character varying
);
ALTER TABLE public.dim_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dim_classes FORCE ROW LEVEL SECURITY;
CREATE POLICY dim_classes_authenticated_only ON public.dim_classes
  USING (current_user = 'authenticated');

-- Les 9 tables de referentiels : creees avec leurs colonnes reelles
-- (catalogue 2026-11-26), toutes accordees integralement par
-- 003-grants.sql. Pas de ligne inseree : aucun controle de 004 ne
-- verifie leur visibilite ligne par ligne (seules les 5 tables "coeur"
-- le sont, controle 2) - seule l'existence des colonnes et le perimetre
-- de GRANT sont exerces pour elles.
CREATE TABLE public.ref_coefficients_matieres (
  id_coefficient integer PRIMARY KEY,
  niveau character varying NOT NULL,
  filiere character varying,
  code_matiere character varying NOT NULL,
  coefficient numeric,
  annee_scolaire character varying NOT NULL,
  created_at timestamp without time zone,
  updated_at timestamp without time zone
);

CREATE TABLE public.ref_coefficients_evaluations (
  id integer PRIMARY KEY,
  niveau character varying NOT NULL,
  code_evaluation character varying NOT NULL,
  coefficient numeric NOT NULL,
  ordre_calcul integer,
  description text,
  type_evaluation character varying,
  created_at timestamp without time zone
);

CREATE TABLE public.seuils_reussite (
  id_seuil uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  categorie character varying NOT NULL,
  code_seuil character varying NOT NULL,
  libelle character varying NOT NULL,
  valeur_min numeric NOT NULL,
  valeur_max numeric,
  ordre_affichage integer NOT NULL,
  couleur character varying,
  description text,
  created_at timestamp with time zone,
  updated_at timestamp with time zone
);

CREATE TABLE public.dim_matieres (
  id_matiere integer PRIMARY KEY,
  code_matiere character varying NOT NULL,
  nom_matiere character varying NOT NULL,
  created_at timestamp without time zone
);

CREATE TABLE public.dim_niveau (
  niveau character varying PRIMARY KEY,
  cycle character varying NOT NULL,
  ordre_niveau integer NOT NULL
);

CREATE TABLE public.dim_evaluations (
  code_evaluation character varying PRIMARY KEY,
  ordre_eval smallint NOT NULL,
  semestre character varying NOT NULL,
  libelle_evaluation character varying NOT NULL,
  libelle_semestre character varying NOT NULL,
  nature character varying,
  coefficient_defaut numeric,
  obligatoire boolean,
  niveaux_concernes text,
  description text,
  created_at timestamp with time zone,
  updated_at timestamp with time zone
);

CREATE TABLE public.dim_semestre (
  semestre character varying PRIMARY KEY,
  ordre_semestre integer NOT NULL
);

CREATE TABLE public.dim_annee_scolaire (
  annee_scolaire character varying PRIMARY KEY,
  annee_debut integer,
  annee_fin integer
);

CREATE TABLE public.dim_etablissement (
  id_etablissement integer PRIMARY KEY,
  code_etablissement character varying NOT NULL,
  nom_etablissement character varying NOT NULL,
  ville character varying,
  statut character varying,
  cycle character varying
);

INSERT INTO public.dim_eleves (id_eleve, code_massar, nom, prenom)
VALUES (1, 'MASSAR-FAKE-0001', 'Fake', 'Student');
INSERT INTO public.notes_matieres (id_note, code_massar, code_matiere, code_periode, note, note_sur, annee_scolaire, etablissement, niveau, classe)
VALUES (1, 'MASSAR-FAKE-0001', 'MAT-FAKE', 'P1', 15.5, 20, '2025-2026', 'ETAB-FAKE', 'NIV-FAKE', 'CLASSE-FAKE');
INSERT INTO public.notes_composantes (id_composante, code_massar, code_matiere, note_lecture, note_production_ecrite, note_oral, moyenne_composantes)
VALUES (1, 'MASSAR-FAKE-0001', 'MAT-FAKE', 7.5, 8.0, 8.5, 8.0);
INSERT INTO public.moyennes_semestrielles_officielles (id_moyenne_sem, code_massar, moyenne_officielle, annee_scolaire, niveau, classe, semestre) VALUES (1, 'MASSAR-FAKE-0001', 14.2, '2025-2026', 'NIV-FAKE', 'CLASSE-FAKE', 'P1');
INSERT INTO public.dim_classes (id, code_massar, etablissement, annee_scolaire) VALUES (1, 'MASSAR-FAKE-0001', 'ETAB-FAKE', '2025-2026');

-- reltuples (utilise par 004-post-check.sql pour distinguer "table vide"
-- de "RLS sans politique") n'est mis a jour que par ANALYZE/VACUUM - reste
-- a 0 juste apres les INSERT ci-dessus sans ceci, meme si la table n'est
-- pas vide. Trouvaille reelle (execution locale) : sans cet ANALYZE, le
-- controle rapportait a tort "probablement une table vide" au lieu de
-- "RLS sans politique". En production, autovacuum tient normalement ces
-- statistiques a jour - a confirmer, pas suppose.
ANALYZE public.dim_eleves, public.notes_matieres, public.notes_composantes, public.moyennes_semestrielles_officielles, public.dim_classes;

-- 33 tables sans RLS -> aucune table ci-dessus hors dim_classes n'a RLS.

-- 609 droits, dont 348 en ecriture, pour anon/authenticated.
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- 14 fonctions SECURITY DEFINER appartenant a un superutilisateur, dont 12
-- executables par authenticated -> reproduit une fonction DEFINER avec
-- EXECUTE laisse a PUBLIC par defaut (le cas a detecter).
CREATE FUNCTION public.admin_reset_password(user_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  RAISE NOTICE 'factice';
END $$;
