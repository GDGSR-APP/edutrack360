-- Jour 2 (partie 2) : controle d'apres-grant. A executer EN SE CONNECTANT
-- COMME etl_source_reader_role lui-meme (pas comme superutilisateur, pas
-- comme supabase_admin) - c'est son perimetre reel qui doit etre observe.
-- A ce stade, LOGIN et le mot de passe ont deja ete poses (voir
-- 002-create-role.sql).
--
-- code_massar EST la cle de jointure note<->eleve ET l'identifiant
-- national - confirme par le directeur de projet (2026-11-25), voir
-- 003-grants.sql pour le detail et le point non tranche associe (texte
-- de l'autorisation a confirmer/amender). Ce fichier l'accorde donc dans
-- `allowed` (controle 2) et NE L'INCLUT PAS dans le controle 8 (colonne
-- sensible refusee) - il y a ete remplace par prenom/nom/date de
-- naissance, qui restent des colonnes distinctes, jamais accordees.
--
-- PAS de \set ON_ERROR_STOP ici (deliberement) : plusieurs blocs ci-dessous
-- s'attendent a un refus (SQLSTATE 42501). Chaque controle est un bloc DO
-- auto-verdictif (RAISE WARNING / RAISE NOTICE 'PASS'), pas un commentaire
-- "attendu : erreur" laisse a la lecture humaine.
--
-- CATALOGUE REEL (docs/phase7/catalogue-source.txt, 2026-11-26) : la liste
-- `allowed` ci-dessous est desormais alignee sur les vrais GRANT de
-- 003-grants.sql (memes gaps signales la-bas : dim_eleves n'a pas
-- unit_id/level_id/class_id/updated_at, dim_classes n'a pas
-- pass_threshold, moyennes_semestrielles_officielles n'a aucune colonne
-- d'horodatage, notes_composantes a 4 colonnes de note distinctes au lieu
-- d'une seule). <SCHEMA_PLACEHOLDER> reste a completer (nom de schema
-- inconnu du catalogue).

-- ------------------------------------------------------------------
-- 1. Perimetre de lecture EXPLICITE, exactement egal a la liste A5.
-- aclexplode() liste uniquement les entrees ou etl_source_reader_role
-- apparait nommement comme beneficiaire - PAS has_column_privilege(), qui
-- inclurait aussi tout ce que le role lirait par heritage PUBLIC sur des
-- objets hors de ce dossier (vues d'extension, autres schemas) et ferait
-- echouer ce controle pour des raisons hors de portee de cette operation.
-- L'heritage PUBLIC est verifie separement, en 1bis, comme un CONSTAT, pas
-- comme un echec de ce controle.
-- ------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  -- Les 14 tables (5 "coeur" + 9 referentiels) ont maintenant toutes des
  -- grants reels dans 003-grants.sql, d'apres le catalogue reel
  -- (docs/phase7/catalogue-source.txt, 2026-11-26) - voir les GAPS
  -- documentes en tete de 003-grants.sql (colonnes attendues mais
  -- absentes du catalogue, non accordees, donc absentes ci-dessous aussi).
  -- Completer les deux fichiers ENSEMBLE, jamais l'un sans l'autre.
  allowed TEXT[] := ARRAY[
    '<SCHEMA_PLACEHOLDER>.dim_eleves.code_massar',
    '<SCHEMA_PLACEHOLDER>.dim_eleves.id_eleve',
    '<SCHEMA_PLACEHOLDER>.dim_classes.code_massar',
    '<SCHEMA_PLACEHOLDER>.dim_classes.updated_at',
    '<SCHEMA_PLACEHOLDER>.dim_classes.id',
    '<SCHEMA_PLACEHOLDER>.dim_classes.etablissement',
    '<SCHEMA_PLACEHOLDER>.dim_classes.annee_scolaire',
    '<SCHEMA_PLACEHOLDER>.notes_matieres.code_massar',
    '<SCHEMA_PLACEHOLDER>.notes_matieres.code_matiere',
    '<SCHEMA_PLACEHOLDER>.notes_matieres.code_periode',
    '<SCHEMA_PLACEHOLDER>.notes_matieres.note',
    '<SCHEMA_PLACEHOLDER>.notes_matieres.note_sur',
    '<SCHEMA_PLACEHOLDER>.notes_matieres.updated_at',
    '<SCHEMA_PLACEHOLDER>.notes_matieres.id_note',
    '<SCHEMA_PLACEHOLDER>.notes_matieres.annee_scolaire',
    '<SCHEMA_PLACEHOLDER>.notes_matieres.etablissement',
    '<SCHEMA_PLACEHOLDER>.notes_matieres.niveau',
    '<SCHEMA_PLACEHOLDER>.notes_matieres.classe',
    '<SCHEMA_PLACEHOLDER>.notes_composantes.code_massar',
    '<SCHEMA_PLACEHOLDER>.notes_composantes.code_matiere',
    '<SCHEMA_PLACEHOLDER>.notes_composantes.note_lecture',
    '<SCHEMA_PLACEHOLDER>.notes_composantes.note_production_ecrite',
    '<SCHEMA_PLACEHOLDER>.notes_composantes.note_oral',
    '<SCHEMA_PLACEHOLDER>.notes_composantes.moyenne_composantes',
    '<SCHEMA_PLACEHOLDER>.notes_composantes.date_maj',
    '<SCHEMA_PLACEHOLDER>.notes_composantes.id_composante',
    '<SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles.code_massar',
    '<SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles.moyenne_officielle',
    '<SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles.id_moyenne_sem',
    '<SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles.annee_scolaire',
    '<SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles.niveau',
    '<SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles.classe',
    '<SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles.semestre',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_matieres.id_coefficient',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_matieres.niveau',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_matieres.filiere',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_matieres.code_matiere',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_matieres.coefficient',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_matieres.annee_scolaire',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_matieres.created_at',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_matieres.updated_at',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_evaluations.id',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_evaluations.niveau',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_evaluations.code_evaluation',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_evaluations.coefficient',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_evaluations.ordre_calcul',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_evaluations.description',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_evaluations.type_evaluation',
    '<SCHEMA_PLACEHOLDER>.ref_coefficients_evaluations.created_at',
    '<SCHEMA_PLACEHOLDER>.seuils_reussite.id_seuil',
    '<SCHEMA_PLACEHOLDER>.seuils_reussite.categorie',
    '<SCHEMA_PLACEHOLDER>.seuils_reussite.code_seuil',
    '<SCHEMA_PLACEHOLDER>.seuils_reussite.libelle',
    '<SCHEMA_PLACEHOLDER>.seuils_reussite.valeur_min',
    '<SCHEMA_PLACEHOLDER>.seuils_reussite.valeur_max',
    '<SCHEMA_PLACEHOLDER>.seuils_reussite.ordre_affichage',
    '<SCHEMA_PLACEHOLDER>.seuils_reussite.couleur',
    '<SCHEMA_PLACEHOLDER>.seuils_reussite.description',
    '<SCHEMA_PLACEHOLDER>.seuils_reussite.created_at',
    '<SCHEMA_PLACEHOLDER>.seuils_reussite.updated_at',
    '<SCHEMA_PLACEHOLDER>.dim_matieres.id_matiere',
    '<SCHEMA_PLACEHOLDER>.dim_matieres.code_matiere',
    '<SCHEMA_PLACEHOLDER>.dim_matieres.nom_matiere',
    '<SCHEMA_PLACEHOLDER>.dim_matieres.created_at',
    '<SCHEMA_PLACEHOLDER>.dim_niveau.niveau',
    '<SCHEMA_PLACEHOLDER>.dim_niveau.cycle',
    '<SCHEMA_PLACEHOLDER>.dim_niveau.ordre_niveau',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.code_evaluation',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.ordre_eval',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.semestre',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.libelle_evaluation',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.libelle_semestre',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.nature',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.coefficient_defaut',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.obligatoire',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.niveaux_concernes',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.description',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.created_at',
    '<SCHEMA_PLACEHOLDER>.dim_evaluations.updated_at',
    '<SCHEMA_PLACEHOLDER>.dim_semestre.semestre',
    '<SCHEMA_PLACEHOLDER>.dim_semestre.ordre_semestre',
    '<SCHEMA_PLACEHOLDER>.dim_annee_scolaire.annee_scolaire',
    '<SCHEMA_PLACEHOLDER>.dim_annee_scolaire.annee_debut',
    '<SCHEMA_PLACEHOLDER>.dim_annee_scolaire.annee_fin',
    '<SCHEMA_PLACEHOLDER>.dim_etablissement.id_etablissement',
    '<SCHEMA_PLACEHOLDER>.dim_etablissement.code_etablissement',
    '<SCHEMA_PLACEHOLDER>.dim_etablissement.nom_etablissement',
    '<SCHEMA_PLACEHOLDER>.dim_etablissement.ville',
    '<SCHEMA_PLACEHOLDER>.dim_etablissement.statut',
    '<SCHEMA_PLACEHOLDER>.dim_etablissement.cycle'
  ];
  actual TEXT[] := '{}';
  extra TEXT[];
  missing TEXT[];
  table_level TEXT[];
BEGIN
  -- Un GRANT SELECT au niveau TABLE (relacl), pas seulement colonne par
  -- colonne, donnerait acces a toutes les colonnes de cette table d'un
  -- coup - exactement ce que ce dossier s'interdit (GRANT colonne par
  -- colonne uniquement). Verifie separement de aclexplode(attacl), qui ne
  -- voit que les droits colonne.
  SELECT array_agg(n.nspname || '.' || c.relname) INTO table_level
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN LATERAL aclexplode(c.relacl) ae
  JOIN pg_roles gr ON gr.oid = ae.grantee
  WHERE gr.rolname = 'etl_source_reader_role'
    AND ae.privilege_type = 'SELECT';

  IF table_level IS NOT NULL THEN
    RAISE WARNING 'ECHEC - GRANT SELECT au niveau TABLE (pas colonne par colonne) trouve sur : % - donne acces a TOUTES les colonnes de cette table, viole le principe colonne par colonne de ce dossier', table_level;
  END IF;

  FOR r IN
    SELECT n.nspname AS schema_name, c.relname AS table_name, a.attname AS column_name
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(a.attacl) ae
    JOIN pg_roles gr ON gr.oid = ae.grantee
    WHERE a.attnum > 0 AND NOT a.attisdropped
      AND gr.rolname = 'etl_source_reader_role'
      AND ae.privilege_type = 'SELECT'
  LOOP
    actual := actual || (r.schema_name || '.' || r.table_name || '.' || r.column_name);
  END LOOP;

  SELECT array_agg(x) INTO extra FROM unnest(actual) x WHERE x <> ALL (allowed);
  SELECT array_agg(x) INTO missing FROM unnest(allowed) x WHERE x <> ALL (actual);

  IF extra IS NOT NULL THEN
    RAISE WARNING 'ECHEC - colonnes accordees EXPLICITEMENT en plus de la liste A5 : %', extra;
  END IF;
  IF missing IS NOT NULL THEN
    RAISE WARNING 'ECHEC - colonnes A5 attendues mais non accordees : %', missing;
  END IF;
  IF extra IS NULL AND missing IS NULL THEN
    RAISE NOTICE 'PASS - grants explicites exactement egaux a la liste A5 (% colonnes)', array_length(actual, 1);
  END IF;
END $$;

-- ------------------------------------------------------------------
-- 1bis. CONSTAT (pas un echec de grant) : colonnes lisibles par heritage
-- (PUBLIC, ou appartenance a un autre role), au-dela des grants explicites
-- ci-dessus. Si cette liste n'est pas vide, c'est un heritage preexistant
-- sur la base source, hors de portee de ce dossier (meme traitement que
-- les fonctions SECURITY DEFINER, voir 5) - a reporter dans
-- docs/phase0/signalement-etat-source.md, pas a corriger ici.
-- ------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  inherited TEXT[];
BEGIN
  -- has_schema_privilege(...,'USAGE') FILTRE AVANT has_column_privilege :
  -- verifie par execution, pas suppose - appeler has_column_privilege sur
  -- une VUE d'un schema sans USAGE pour le role leve "permission denied
  -- for schema", une vraie erreur Postgres qui interromprait ce bloc
  -- entier sans ce filtre. Semantiquement correct de toute facon : sans
  -- USAGE, rien dans ce schema n'est reellement accessible, quel que
  -- soit l'ACL de la table/colonne.
  SELECT array_agg(n.nspname || '.' || c.relname || '.' || a.attname) INTO inherited
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE a.attnum > 0 AND NOT a.attisdropped
    AND c.relkind IN ('r', 'v', 'm', 'p')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND has_schema_privilege(n.oid, 'USAGE')
    AND has_column_privilege(format('%I.%I', n.nspname, c.relname)::regclass, a.attname, 'SELECT')
    AND NOT EXISTS (
      SELECT 1 FROM aclexplode(a.attacl) ae
      JOIN pg_roles gr ON gr.oid = ae.grantee
      WHERE gr.rolname = 'etl_source_reader_role' AND ae.privilege_type = 'SELECT'
    );

  IF inherited IS NOT NULL THEN
    RAISE WARNING 'CONSTAT (pas une correction demandee ici) - colonnes lisibles par heritage (PUBLIC ou autre), hors des grants explicites de ce dossier : % - a signaler dans docs/phase0/signalement-etat-source.md', inherited;
  ELSE
    RAISE NOTICE 'PASS - aucune lecture herite au-dela des grants explicites';
  END IF;
END $$;

-- ------------------------------------------------------------------
-- 1ter. EXCLUSION EXPLICITE (decision du directeur de projet, 2026-11-26,
-- voir 003-grants.sql point 7) : statut_ebs et dossier_ebs designent tres
-- probablement des eleves a besoins specifiques - une donnee de SANTE OU
-- DE HANDICAP, categorie plus protegee que les notes sous la loi
-- marocaine 09-08. cohorte et nouveau_arrivant sont incluses dans la meme
-- exclusion tant que leur nature n'est pas etablie. Ce controle ECHOUE
-- (pas un simple CONSTAT) si le role y a acces, par grant explicite OU
-- par heritage (PUBLIC ou autre) - contrairement au controle 1bis, qui ne
-- fait que signaler l'heritage sans le refuser. N'accorder ces colonnes
-- qu'avec une decision ecrite DISTINCTE de ce dossier et l'avis rendu sur
-- le cadre legal - jamais via une mise a jour normale de 003-grants.sql.
-- ------------------------------------------------------------------
DO $$
DECLARE
  bad TEXT[];
BEGIN
  SELECT array_agg(n.nspname || '.' || c.relname || '.' || a.attname) INTO bad
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE a.attnum > 0 AND NOT a.attisdropped
    AND c.relkind IN ('r', 'v', 'm', 'p')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND a.attname IN ('statut_ebs', 'dossier_ebs', 'cohorte', 'nouveau_arrivant')
    AND has_schema_privilege(n.oid, 'USAGE')
    AND has_column_privilege(format('%I.%I', n.nspname, c.relname)::regclass, a.attname, 'SELECT');

  IF bad IS NOT NULL THEN
    RAISE WARNING 'ECHEC - colonne(s) de la liste d''exclusion explicite (sante/handicap, loi 09-08) lisible(s) par ce role : % - voir 003-grants.sql point 7, decision ecrite distincte requise avant tout acces', bad;
  ELSE
    RAISE NOTICE 'PASS - aucune colonne de la liste d''exclusion explicite (statut_ebs, dossier_ebs, cohorte, nouveau_arrivant) accessible';
  END IF;
END $$;

-- ------------------------------------------------------------------
-- 2. Le role lit REELEMENT ce qu'il doit lire : compte de lignes par
-- table A5 (une privilege accordee qui renvoie 0 ligne a cause d'une RLS
-- source, sans politique pour ce role, est un echec OPERATIONNEL meme si
-- le GRANT est correct - a distinguer d'un refus de grant). Signale aussi
-- si RLS est active sur la table, information utile meme quand la lecture
-- fonctionne (une future politique pourrait la faire taire silencieusement).
-- ------------------------------------------------------------------
DO $$
DECLARE
  t RECORD;
  n_rows BOOLEAN;
  has_rls BOOLEAN;
  est_rows REAL;
BEGIN
  -- Les 5 tables "coeur" uniquement - voir le commentaire sur `allowed`
  -- au controle 1 : les 9 tables de referentiels n'ont encore aucun
  -- grant, rien a verifier ici pour elles tant que 003-grants.sql n'est
  -- pas complete a leur sujet.
  FOR t IN VALUES
    ('<SCHEMA_PLACEHOLDER>', 'dim_eleves'),
    ('<SCHEMA_PLACEHOLDER>', 'dim_classes'),
    ('<SCHEMA_PLACEHOLDER>', 'notes_matieres'),
    ('<SCHEMA_PLACEHOLDER>', 'notes_composantes'),
    ('<SCHEMA_PLACEHOLDER>', 'moyennes_semestrielles_officielles')
  LOOP
    -- EXISTS plutot que count(*) : count(*) parcourt la table entiere, ce
    -- qui est acceptable sur un gabarit de test mais pas sur une table de
    -- production potentiellement volumineuse. reltuples (estimation du
    -- planificateur, pas un compte exact) permet de distinguer "table
    -- probablement vide" de "table non vide mais rien de visible" sans
    -- scanner la table pour le confirmer.
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I)', t.column1, t.column2) INTO n_rows;
    SELECT relrowsecurity, c.reltuples INTO has_rls, est_rows FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = t.column1 AND c.relname = t.column2;
    IF has_rls THEN
      RAISE WARNING 'CONSTAT - %.% a RLS active (relrowsecurity=true) - verifier qu''une politique couvre bien etl_source_reader_role, sinon la lecture renvoie 0 ligne silencieusement malgre le GRANT', t.column1, t.column2;
    END IF;
    IF NOT n_rows THEN
      IF est_rows > 0 THEN
        RAISE WARNING 'ECHEC OPERATIONNEL - %.% accorde en lecture, estimation du planificateur a ~% ligne(s), mais AUCUNE visible pour ce role (RLS sans politique, tres probablement)', t.column1, t.column2, est_rows;
      ELSE
        RAISE WARNING 'CONSTAT - %.% ne retourne aucune ligne visible ; estimation du planificateur a ~0 ligne - probablement une table vide, pas un refus. A confirmer par le directeur de projet si ce n''est pas attendu.', t.column1, t.column2;
      END IF;
    ELSE
      RAISE NOTICE 'PASS - %.% : au moins une ligne lisible (EXISTS vrai)', t.column1, t.column2;
    END IF;
  END LOOP;
END $$;

-- ------------------------------------------------------------------
-- 3. Aucun droit d'ecriture, sur aucune colonne, aucune table (effectif,
-- heritage inclus : un droit d'ecriture herite est tout aussi dangereux
-- qu'un droit accorde explicitement par erreur).
-- ------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  bad TEXT[];
BEGIN
  FOR r IN
    SELECT n.nspname AS schema_name, c.relname AS table_name, a.attname AS column_name,
           format('%I.%I', n.nspname, c.relname)::regclass AS rel
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE a.attnum > 0 AND NOT a.attisdropped
      AND c.relkind IN ('r', 'v', 'm', 'p')
      AND n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND has_schema_privilege(n.oid, 'USAGE')
  LOOP
    IF has_column_privilege(r.rel, r.column_name, 'INSERT')
       OR has_column_privilege(r.rel, r.column_name, 'UPDATE')
       OR has_column_privilege(r.rel, r.column_name, 'REFERENCES') THEN
      bad := array_append(bad, r.schema_name || '.' || r.table_name || '.' || r.column_name);
    END IF;
  END LOOP;

  -- bad reste NULL (jamais assigne) si aucune colonne n'est trouvee - un
  -- tableau initialise a '{}' est NON NULL, ce qui faisait toujours
  -- echouer ce controle avant correction (bug trouve par execution locale,
  -- jamais par simple lecture).
  IF bad IS NOT NULL THEN
    RAISE WARNING 'ECHEC - droit d''ecriture colonne trouve sur : %', bad;
  ELSE
    RAISE NOTICE 'PASS - aucun droit d''ecriture colonne';
  END IF;
END $$;

DO $$
DECLARE
  r RECORD;
  bad TEXT[];
BEGIN
  FOR r IN
    SELECT n.nspname AS schema_name, c.relname AS table_name,
           format('%I.%I', n.nspname, c.relname)::regclass AS rel
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p')
      AND n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND has_schema_privilege(n.oid, 'USAGE')
  LOOP
    IF has_table_privilege(r.rel, 'DELETE') OR has_table_privilege(r.rel, 'TRUNCATE') THEN
      bad := array_append(bad, r.schema_name || '.' || r.table_name);
    END IF;
  END LOOP;

  IF bad IS NOT NULL THEN
    RAISE WARNING 'ECHEC - DELETE/TRUNCATE trouve sur : %', bad;
  ELSE
    RAISE NOTICE 'PASS - aucun droit DELETE/TRUNCATE';
  END IF;
END $$;

-- ------------------------------------------------------------------
-- 3bis. Aucun droit CREATE herite sur aucun schema (un CREATE herite
-- permettrait au role de posseder des objets, ce qu'aucun grant de ce
-- dossier n'accorde et que 001a/001b supposent ne jamais arriver).
-- ------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  bad TEXT[];
BEGIN
  FOR r IN SELECT nspname FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema') LOOP
    IF has_schema_privilege('etl_source_reader_role', r.nspname, 'CREATE') THEN
      bad := array_append(bad, r.nspname);
    END IF;
  END LOOP;
  IF bad IS NOT NULL THEN
    RAISE WARNING 'ECHEC - CREATE herite sur le(s) schema(s) : %', bad;
  ELSE
    RAISE NOTICE 'PASS - aucun CREATE herite sur aucun schema';
  END IF;
END $$;

-- ------------------------------------------------------------------
-- 4. Tentative d'ecriture reelle, refusee - verifiee par le code d'erreur,
-- pas par un commentaire. BEGIN/ROLLBACK explicites AUTOUR du bloc DO (pas
-- a l'interieur : un bloc PL/pgSQL ne peut pas executer ces commandes
-- lui-meme) : si l'UPDATE reussissait reellement (signe que le grant
-- existe par erreur), ce ROLLBACK l'annule quand meme.
-- ------------------------------------------------------------------
BEGIN;
DO $$
BEGIN
  BEGIN
    EXECUTE format(
      'UPDATE %I.%I SET %I = %I WHERE false',
      '<SCHEMA_PLACEHOLDER>', 'notes_matieres', 'note', 'note'
    );
    RAISE WARNING 'ECHEC - la tentative d''ecriture a reussi, elle devait etre refusee';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS - ecriture refusee (SQLSTATE 42501) comme attendu';
  END;
END $$;
ROLLBACK;

-- ------------------------------------------------------------------
-- 5. Lecture refusee sur une colonne sensible nommee explicitement -
-- complement au balayage (1), qui prouve l'absence de grant explicite ;
-- ce bloc prouve en plus que la tentative echoue bien avec le bon code
-- d'erreur. Colonne reelle (docs/phase7/catalogue-source.txt) : nom -
-- PAS code_massar, qui est intentionnellement accorde : voir le
-- commentaire en tete de fichier et 003-grants.sql. prenom, cohorte,
-- statut_ebs, nouveau_arrivant et dossier_ebs sont d'autres colonnes
-- sensibles de dim_eleves, non testees ici individuellement mais toutes
-- couvertes par le balayage du controle 1 (aucune n'y est dans `allowed`).
-- ------------------------------------------------------------------
DO $$
BEGIN
  BEGIN
    EXECUTE format(
      'SELECT %I FROM %I.%I LIMIT 1',
      'nom', '<SCHEMA_PLACEHOLDER>', 'dim_eleves'
    );
    RAISE WARNING 'ECHEC - la lecture de la colonne sensible a reussi, elle devait etre refusee';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS - lecture refusee (SQLSTATE 42501) comme attendu';
  END;
END $$;

-- ------------------------------------------------------------------
-- 6. Fonctions SECURITY DEFINER : balayage par pg_proc.prosecdef, pas une
-- liste de noms a tenir a jour a la main.
--
-- CORRECTION (point signale par le directeur de projet, 2026-11-27,
-- apres le jour 2 reel) : has_function_privilege(signature, 'EXECUTE')
-- SANS argument de role verifie le privilege EFFECTIF du role courant -
-- il NE DISTINGUE PAS un octroi herite de PUBLIC d'un octroi NOMME au
-- role. Verifie par execution locale (deux fixtures, l'une accordee a
-- PUBLIC, l'autre nommement a un role de test) : la version precedente
-- de ce controle rapportait les deux de maniere identique, sans aucun
-- moyen de les separer dans sa sortie. Corrige en explosant proacl
-- directement (aclexplode) : grantee = 0 est PUBLIC (confirme par
-- execution - aucune ligne pg_roles ne correspond a l'oid 0), tout
-- autre grantee est un role nomme.
--
-- SECONDE TROUVAILLE, EN VERIFIANT CETTE CORRECTION PAR EXECUTION (pas
-- seulement relue) : proacl est NULL par defaut tant qu'aucun GRANT/
-- REVOKE n'a jamais touche une fonction - aclexplode(NULL) ne renvoie
-- AUCUNE ligne, alors que has_function_privilege() renvoie bien TRUE
-- pour un role quelconque dans ce cas (la regle par defaut de Postgres,
-- "PUBLIC a EXECUTE sur les fonctions", s'applique sans jamais etre
-- materialisee en ligne d'ACL). Confirme par deux fonctions de test :
-- l'une jamais touchee (proacl NULL, EXECUTE visible pour un role
-- quelconque) et l'autre explicitement restreinte
-- (REVOKE ... FROM PUBLIC puis GRANT a un seul role nomme - proacl
-- devient {ce_role=X/...}, EXECUTE invisible pour un role quelconque).
-- C'est exactement le motif qui explique dblink_connect_u : si son ACL
-- reelle est restreinte comme le releve du 26/11 le montre, elle ne
-- doit PAS apparaitre dans via_public ci-dessous - seul un veritable
-- NULL (jamais touche) ou une ligne PUBLIC explicite doit y apparaitre.
--
-- Un heritage PUBLIC preexistant (NULL ou explicite) n'est PAS un echec
-- de cette operation - c'est l'etat de la base source, hors perimetre
-- de ce dossier (corriger modifierait un droit existant sur la source) :
-- AVERTISSEMENT, avec son propre decompte, a signaler dans
-- docs/phase0/signalement-etat-source.md. Seul un octroi NOMME au role
-- (qui viendrait de ce dossier ou d'une erreur de GRANT) est un ECHEC
-- reel de ce controle.
-- ------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  via_public TEXT[];
  via_role_nomme TEXT[];
  total INT := 0;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS signature, p.proacl
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.prosecdef
      AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  LOOP
    total := total + 1;

    IF r.proacl IS NULL OR EXISTS (
      SELECT 1 FROM aclexplode(r.proacl) ae
      WHERE ae.grantee = 0 AND ae.privilege_type = 'EXECUTE'
    ) THEN
      via_public := array_append(via_public, r.signature::TEXT);
    END IF;

    IF r.proacl IS NOT NULL AND EXISTS (
      SELECT 1 FROM aclexplode(r.proacl) ae
      JOIN pg_roles gr ON gr.oid = ae.grantee
      WHERE gr.rolname = 'etl_source_reader_role' AND ae.privilege_type = 'EXECUTE'
    ) THEN
      via_role_nomme := array_append(via_role_nomme, r.signature::TEXT);
    END IF;
  END LOOP;

  IF via_public IS NOT NULL THEN
    RAISE WARNING 'CONSTAT - heritage PUBLIC preexistant sur % fonction(s) SECURITY DEFINER sur % trouvees (pas un echec de cette operation, etat de la source) : % - a signaler dans docs/phase0/signalement-etat-source.md', array_length(via_public, 1), total, via_public;
  END IF;

  IF via_role_nomme IS NOT NULL THEN
    RAISE WARNING 'ECHEC - EXECUTE accorde NOMMEMENT a etl_source_reader_role (pas par heritage PUBLIC) sur % fonction(s) SECURITY DEFINER : % - viendrait de ce dossier ou d''une erreur de GRANT, a corriger', array_length(via_role_nomme, 1), via_role_nomme;
  END IF;

  IF via_public IS NULL AND via_role_nomme IS NULL THEN
    RAISE NOTICE 'PASS - aucun EXECUTE (ni PUBLIC ni nomme) sur les % fonctions SECURITY DEFINER trouvees', total;
  END IF;
END $$;

-- ------------------------------------------------------------------
-- 7. Perimetre du role lui-meme : aucune appartenance dans un sens ni
-- dans l'autre (meme verification, les deux sens, que celle ajoutee pour
-- auth_bootstrap_owner suite a la relecture de Phase 6).
-- ------------------------------------------------------------------
SELECT r.rolname AS etl_source_reader_role_est_membre_de
FROM pg_auth_members m
JOIN pg_roles me ON me.oid = m.member
JOIN pg_roles r ON r.oid = m.roleid
WHERE me.rolname = 'etl_source_reader_role';
-- Attendu : aucune ligne.

SELECT me.rolname AS est_membre_de_etl_source_reader_role
FROM pg_auth_members m
JOIN pg_roles r ON r.oid = m.roleid
JOIN pg_roles me ON me.oid = m.member
WHERE r.rolname = 'etl_source_reader_role';
-- Attendu : aucune ligne.
