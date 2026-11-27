-- Jour 2 (partie 1) : octroi des droits de lecture, colonne par colonne,
-- limite a la liste A5. A executer SUR LA BASE SOURCE, APRES
-- 002-create-role.sql. Le role reste NOLOGIN a ce stade - GRANT ne
-- requiert pas que le beneficiaire ait LOGIN. LOGIN et le mot de passe
-- sont poses APRES ce script, juste avant 004-post-check.sql.
--
-- A EXECUTER SOUS `supabase_admin`, PAS `postgres` : mesure par le
-- directeur de projet le 05/11/2026, `postgres` n'est PAS superutilisateur
-- sur cette instance (rolsuper = f), seul `supabase_admin` l'est. Connexion
-- SQL directe dans le conteneur - voir docs/phase7/dossier-role-lecture-
-- production.md, section "Execution sous supabase_admin".
--
-- ====================================================================
-- code_massar (confirme par le directeur de projet, 2026-11-25) EST a la
-- fois la cle de jointure note<->eleve ET l'identifiant national de
-- l'eleve. Ce script l'accorde INTENTIONNELLEMENT, exactement comme
-- l'ETL en a besoin pour joindre les tables et alimenter la table de
-- correspondance (docs/architecture/topologie-reseau.md) - CE N'EST PAS
-- une violation de A5, A5 regit la base APPLICATIVE, pas la lecture
-- depuis la source par l'ETL.
--
-- AUTORISATION AMENDEE (confirme par le directeur de projet, 2026-11-25) :
-- le texte signe distingue desormais explicitement le perimetre LU a la
-- source (inclut code_massar, requis par la jointure) du perimetre qui
-- entre dans la base APPLICATIVE (ne contient jamais code_massar,
-- seulement le code opaque). Le point non tranche sur la formulation de
-- l'annexe est donc RESOLU - plus de blocage sur ce point.
--
-- L'INVARIANT REEL, QUE CE SCRIPT NE PEUT PAS A LUI SEUL GARANTIR :
-- code_massar ne doit JAMAIS atteindre la base applicative. Seul le code
-- eleve OPAQUE, aleatoire, non calculable (student_code, A5) y entre.
-- Cet invariant est desormais construit ET teste cote base applicative
-- (Phase 7, depot EduTrack360) : get_or_create_student_code (store de
-- pseudonymisation, hors de ce depot) ne renvoie que le code opaque ;
-- load_grade/load_student_average ne recoivent jamais code_massar en
-- parametre ; tests/deny/sentinel-code-massar-sweep.test.js fait
-- transiter une sentinelle par ce chemin et balaie ensuite toutes les
-- colonnes texte de la base applicative - zero occurrence. Plus un
-- controle en attente - ce commentaire annoncait une inscription dans
-- docs/phase0/controles-en-attente.md qui n'a en realite jamais ete
-- faite (verifie par relecture directe du fichier, pas suppose) ; sans
-- objet desormais, le test existe et passe.
--
-- PERIMETRE DES TABLES CONFIRME (directeur de projet, 2026-11-25), 14
-- tables pour le module notes :
--   dim_eleves, dim_classes, notes_matieres, notes_composantes,
--   moyennes_semestrielles_officielles, ref_coefficients_matieres,
--   ref_coefficients_evaluations, seuils_reussite, dim_matieres,
--   dim_niveau, dim_evaluations, dim_semestre, dim_annee_scolaire,
--   dim_etablissement.
-- HORS PERIMETRE pour l'instant (avenant si besoin plus tard) :
--   notes_regionales, moyennes_generales_annuelles, hist_moyennes_1BAC,
--   hist_notes_matieres, hist_notes_examens.
--
-- CATALOGUE REEL OBTENU (docs/phase7/catalogue-source.txt, directeur de
-- projet, 2026-11-26) : les 14 tables ont maintenant un catalogue colonne
-- par colonne reel (information_schema.columns). Les placeholders de
-- COLONNE sont donc remplaces ci-dessous par les noms reels - SAUF pour
-- les cas signales explicitement en GAP ou AMBIGU, ou aucun nom n'a ete
-- invente. <SCHEMA_PLACEHOLDER> reste un placeholder : le catalogue ne
-- donne pas le nom du schema, ne pas supposer "public".
--
-- POINTS TRANCHES PAR LE DIRECTEUR DE PROJET LE 2026-11-26, EN REPONSE AU
-- RAPPORT DE GAPS DE CETTE SESSION :
--   1. NORMAL ET ATTENDU, pas un gap : un eleve change de classe chaque
--      annee scolaire, le rattachement unite/niveau/classe vit dans
--      dim_classes PAR ANNEE SCOLAIRE, pas dans dim_eleves. L'annexe A5
--      sera corrigee sur ce point (imprecision de redaction, pas une
--      erreur de perimetre). dim_eleves n'accorde donc legitimement que
--      code_massar et id_eleve.
--   2 et 6. CONTRAINTE DOCUMENTEE DU DOSSIER, PAS UN GAP A CONTOURNER :
--      ni dim_eleves ni moyennes_semestrielles_officielles n'ont de
--      colonne d'horodatage exploitable pour un suivi incremental. Le
--      chargement se fera donc par RECHARGE COMPLETE de l'annee scolaire
--      en cours, pas en incremental - les imports sont de l'ordre de 3 a
--      4 par mois, le volume le permet (decision du directeur de projet,
--      2026-11-26). Aucune colonne de substitution n'est accordee.
--   3. CONFIRME : les seuils de reussite vivent dans seuils_reussite
--      (accordee integralement plus bas) ET dans une table nommee
--      "ref_config_seuils" par le directeur de projet - cette derniere
--      N'EST PAS dans le catalogue recu (docs/phase7/catalogue-source.txt)
--      ni dans le perimetre des 14 tables confirme le 2026-11-25. AUCUN
--      GRANT n'est ajoute pour elle ici : son catalogue de colonnes doit
--      d'abord etre obtenu et son ajout au perimetre confirme (avenant),
--      exactement comme pour toute autre table hors perimetre. dim_classes
--      ne recoit rien de plus (pass_threshold confirme absent, intentionnel).
--   4. CONFIRME, les 4 colonnes de notes_composantes restent accordees :
--      lecture, production ecrite et oral sont precisement ce qui permet
--      de comprendre l'origine d'une difficulte, ce que la moyenne seule
--      masquerait (justification du directeur de projet, 2026-11-26).
--   5. NON TRANCHE, a l'usage : semestre et code_evaluation tiennent lieu
--      de "periode" sur notes_composantes - a confirmer en pratique, rien
--      n'est devine ni accorde ici tant que ce n'est pas confirme.
--   7. EXCLUSION EXPLICITE, DECISION LA PLUS IMPORTANTE DE CETTE REVISION :
--      statut_ebs et dossier_ebs designent tres probablement des eleves a
--      besoins specifiques - une donnee de SANTE OU DE HANDICAP, categorie
--      plus protegee que les notes sous la loi marocaine 09-08 relative a
--      la protection des donnees a caractere personnel. cohorte et
--      nouveau_arrivant sont incluses dans la meme exclusion tant que leur
--      nature n'est pas etablie. CES QUATRE COLONNES (sur dim_eleves ET
--      dim_classes, partout ou elles existent) NE SONT ACCORDEES NI
--      MAINTENANT NI PLUS TARD sans une decision ecrite DISTINCTE de ce
--      dossier et l'avis rendu sur le cadre legal (decision du directeur
--      de projet, 2026-11-26). 004-post-check.sql porte un controle dedie
--      qui ECHOUE si le role y a jamais acces, par grant explicite ou par
--      heritage - ce n'est pas seulement un constat.
--
-- LISTE D'EXCLUSION EXPLICITE (ne jamais accorder sans l'avis legal et une
-- decision ecrite distincte - directeur de projet, 2026-11-26) :
--   dim_eleves.statut_ebs, dim_eleves.dossier_ebs, dim_eleves.cohorte,
--   dim_eleves.nouveau_arrivant, dim_classes.statut_ebs,
--   dim_classes.dossier_ebs, dim_classes.cohorte, dim_classes.nouveau_arrivant.
--
-- REFERENTIELS : decision confirmee (directeur de projet, 2026-11-26) -
-- integralite de leurs colonnes accordee pour les 9 tables desormais
-- toutes cataloguees, ce sont des tables de configuration sans donnee
-- individuelle, aucune restriction colonne par colonne necessaire.
--
-- POINT 9 - GAP TROUVE EN CONSTRUISANT LE JOB ETL (2026-11-26, AVANT LE
-- JOUR 2) : aucune colonne de PORTEE (annee scolaire) ni de RATTACHEMENT
-- (etablissement/niveau/classe) n'etait accordee sur notes_matieres,
-- moyennes_semestrielles_officielles, ni dim_classes (etablissement
-- seul y manquait). Sans elles, le job ne peut determiner ni l'annee
-- scolaire d'une ligne, ni son unite, ni son niveau, ni sa classe -
-- aucune ligne n'aurait jamais ete chargeable, toutes seraient parties
-- en quarantaine ou auraient fait echouer le job. Ajoute ci-dessous :
-- annee_scolaire/etablissement/niveau/classe sur notes_matieres (les 4
-- existent directement sur cette table, pas de jointure necessaire) ;
-- annee_scolaire/niveau/classe sur moyennes_semestrielles_officielles
-- (cette table n'a PAS sa propre colonne etablissement) ; etablissement
-- sur dim_classes (necessaire pour resoudre l'unite des moyennes par
-- jointure sur code_massar + annee_scolaire). Trouve avant jour 2 -
-- amende maintenant, pas rattrape apres coup.
-- ====================================================================

\set ON_ERROR_STOP on

BEGIN;

  GRANT USAGE ON SCHEMA <SCHEMA_PLACEHOLDER> TO etl_source_reader_role;

  -- ------------------------------------------------------------------
  -- dim_eleves
  -- ------------------------------------------------------------------
  GRANT SELECT (code_massar) ON <SCHEMA_PLACEHOLDER>.dim_eleves TO etl_source_reader_role;
  -- Confirme normal (point 1, 2026-11-26) : le rattachement unite/niveau/
  -- classe vit dans dim_classes par annee scolaire, pas ici - rien a
  -- accorder sur dim_eleves a ce titre. Pas d'updated_at sur cette table
  -- (point 2) : la recharge se fait en complet, pas en incremental.
  GRANT SELECT (id_eleve) ON <SCHEMA_PLACEHOLDER>.dim_eleves TO etl_source_reader_role;
  -- EXCLUSION EXPLICITE (point 7, voir tete de fichier) : statut_ebs,
  -- dossier_ebs, cohorte, nouveau_arrivant ne sont JAMAIS accordees ici.

  -- ------------------------------------------------------------------
  -- dim_classes (code_massar confirme reellement present sur cette table,
  -- d'apres le catalogue reel - le directeur de projet avait raison)
  -- ------------------------------------------------------------------
  GRANT SELECT (code_massar) ON <SCHEMA_PLACEHOLDER>.dim_classes TO etl_source_reader_role;
  -- Confirme (point 3, 2026-11-26) : pass_threshold n'existe pas sur
  -- dim_classes, les seuils vivent dans seuils_reussite et dans
  -- ref_config_seuils (table hors catalogue et hors perimetre, voir tete
  -- de fichier) - rien n'est accorde ici a ce titre.
  GRANT SELECT (updated_at) ON <SCHEMA_PLACEHOLDER>.dim_classes TO etl_source_reader_role;
  GRANT SELECT (id) ON <SCHEMA_PLACEHOLDER>.dim_classes TO etl_source_reader_role;
  -- AJOUTE (point 9, 2026-11-26, en construisant le job ETL) : etablissement
  -- manquait completement du perimetre initial, sur AUCUNE des 3 tables qui
  -- en ont besoin - sans cette colonne, aucune moyenne (qui n'a pas sa
  -- propre colonne etablissement) ne peut jamais etre rattachee a une
  -- unite. Necessaire pour que moyennes_semestrielles_officielles puisse
  -- resoudre son unite par jointure sur (code_massar, annee_scolaire).
  GRANT SELECT (etablissement) ON <SCHEMA_PLACEHOLDER>.dim_classes TO etl_source_reader_role;
  -- annee_scolaire est necessaire ICI AUSSI (trouvaille reelle, en
  -- ecrivant la requete de jointure du job) : meme une colonne utilisee
  -- UNIQUEMENT dans une condition de jointure (jamais selectionnee en
  -- sortie) exige le privilege colonne par colonne - Postgres verifie
  -- chaque colonne referencee, pas seulement celles de la liste SELECT.
  GRANT SELECT (annee_scolaire) ON <SCHEMA_PLACEHOLDER>.dim_classes TO etl_source_reader_role;
  -- EXCLUSION EXPLICITE (point 7, voir tete de fichier) : statut_ebs,
  -- dossier_ebs, cohorte, nouveau_arrivant ne sont JAMAIS accordees ici.

  -- ------------------------------------------------------------------
  -- notes_matieres
  -- ------------------------------------------------------------------
  GRANT SELECT (code_massar) ON <SCHEMA_PLACEHOLDER>.notes_matieres TO etl_source_reader_role;
  GRANT SELECT (code_matiere) ON <SCHEMA_PLACEHOLDER>.notes_matieres TO etl_source_reader_role;
  GRANT SELECT (code_periode) ON <SCHEMA_PLACEHOLDER>.notes_matieres TO etl_source_reader_role;
  GRANT SELECT (note) ON <SCHEMA_PLACEHOLDER>.notes_matieres TO etl_source_reader_role;
  GRANT SELECT (note_sur) ON <SCHEMA_PLACEHOLDER>.notes_matieres TO etl_source_reader_role;
  GRANT SELECT (updated_at) ON <SCHEMA_PLACEHOLDER>.notes_matieres TO etl_source_reader_role;
  GRANT SELECT (id_note) ON <SCHEMA_PLACEHOLDER>.notes_matieres TO etl_source_reader_role;
  -- AJOUTE (point 9, 2026-11-26, en construisant le job ETL) : aucune
  -- colonne de portee (annee scolaire) ni de rattachement (unite, niveau,
  -- classe) n'etait accordee sur cette table - le job ne pouvait
  -- litteralement pas savoir a quelle annee scolaire, unite, niveau ou
  -- classe une note appartenait. Ces 4 colonnes existent directement sur
  -- notes_matieres (denormalisees, pas besoin d'une jointure vers
  -- dim_classes pour cette table precise).
  GRANT SELECT (annee_scolaire) ON <SCHEMA_PLACEHOLDER>.notes_matieres TO etl_source_reader_role;
  GRANT SELECT (etablissement) ON <SCHEMA_PLACEHOLDER>.notes_matieres TO etl_source_reader_role;
  GRANT SELECT (niveau) ON <SCHEMA_PLACEHOLDER>.notes_matieres TO etl_source_reader_role;
  GRANT SELECT (classe) ON <SCHEMA_PLACEHOLDER>.notes_matieres TO etl_source_reader_role;

  -- ------------------------------------------------------------------
  -- notes_composantes (voir notes 4 et 5 en tete de fichier : les 4
  -- colonnes de note sont confirmees et justifiees, code_periode reste
  -- non tranche)
  -- ------------------------------------------------------------------
  GRANT SELECT (code_massar) ON <SCHEMA_PLACEHOLDER>.notes_composantes TO etl_source_reader_role;
  GRANT SELECT (code_matiere) ON <SCHEMA_PLACEHOLDER>.notes_composantes TO etl_source_reader_role;
  -- NON TRANCHE (point 5) : pas de code_periode sur notes_composantes -
  -- semestre et code_evaluation en tiennent lieu mais aucun n'est accorde
  -- ici tant que leur usage exact n'est pas confirme a l'usage.
  -- Confirme et justifie (point 4, 2026-11-26) : lecture, production
  -- ecrite et oral permettent de comprendre l'origine d'une difficulte,
  -- ce que moyenne_composantes seule masquerait.
  GRANT SELECT (note_lecture) ON <SCHEMA_PLACEHOLDER>.notes_composantes TO etl_source_reader_role;
  GRANT SELECT (note_production_ecrite) ON <SCHEMA_PLACEHOLDER>.notes_composantes TO etl_source_reader_role;
  GRANT SELECT (note_oral) ON <SCHEMA_PLACEHOLDER>.notes_composantes TO etl_source_reader_role;
  GRANT SELECT (moyenne_composantes) ON <SCHEMA_PLACEHOLDER>.notes_composantes TO etl_source_reader_role;
  -- date_maj est le nom reel le plus proche d'un "updated_at" sur cette
  -- table (voir note 4) - accorde, mais a confirmer semantiquement.
  GRANT SELECT (date_maj) ON <SCHEMA_PLACEHOLDER>.notes_composantes TO etl_source_reader_role;
  GRANT SELECT (id_composante) ON <SCHEMA_PLACEHOLDER>.notes_composantes TO etl_source_reader_role;

  -- ------------------------------------------------------------------
  -- moyennes_semestrielles_officielles (voir point 6 en tete de fichier :
  -- aucune colonne d'horodatage - recharge complete, pas incrementale)
  -- ------------------------------------------------------------------
  GRANT SELECT (code_massar) ON <SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles TO etl_source_reader_role;
  GRANT SELECT (moyenne_officielle) ON <SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles TO etl_source_reader_role;
  GRANT SELECT (id_moyenne_sem) ON <SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles TO etl_source_reader_role;
  -- AJOUTE (point 9, 2026-11-26, en construisant le job ETL) : meme gap
  -- que notes_matieres - aucune portee ni rattachement n'etait accorde.
  -- Cette table n'a PAS sa propre colonne etablissement (contrairement a
  -- notes_matieres) : l'unite se resout par jointure sur dim_classes.etablissement
  -- via (code_massar, annee_scolaire) - d'ou l'ajout symmetrique sur
  -- dim_classes ci-dessus.
  GRANT SELECT (annee_scolaire) ON <SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles TO etl_source_reader_role;
  GRANT SELECT (niveau) ON <SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles TO etl_source_reader_role;
  GRANT SELECT (classe) ON <SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles TO etl_source_reader_role;
  -- AJOUTE (point 9, suite, 2026-11-27, en branchant load_student_average
  -- dans le job) : semestre manquait aussi - sans lui, le job ne peut
  -- determiner A QUEL SEMESTRE (periode) une moyenne generale appartient.
  -- Trouve en ecrivant la lecture reelle, pas suppose a l'avance.
  GRANT SELECT (semestre) ON <SCHEMA_PLACEHOLDER>.moyennes_semestrielles_officielles TO etl_source_reader_role;

  -- ------------------------------------------------------------------
  -- REFERENTIELS : decision confirmee par le directeur de projet
  -- (2026-11-26) - toutes leurs colonnes sont accordees, ce sont des
  -- tables de configuration sans donnee individuelle.
  -- ------------------------------------------------------------------
  GRANT SELECT (id_coefficient, niveau, filiere, code_matiere, coefficient, annee_scolaire, created_at, updated_at)
    ON <SCHEMA_PLACEHOLDER>.ref_coefficients_matieres TO etl_source_reader_role;

  GRANT SELECT (id, niveau, code_evaluation, coefficient, ordre_calcul, description, type_evaluation, created_at)
    ON <SCHEMA_PLACEHOLDER>.ref_coefficients_evaluations TO etl_source_reader_role;

  GRANT SELECT (id_seuil, categorie, code_seuil, libelle, valeur_min, valeur_max, ordre_affichage, couleur, description, created_at, updated_at)
    ON <SCHEMA_PLACEHOLDER>.seuils_reussite TO etl_source_reader_role;

  GRANT SELECT (id_matiere, code_matiere, nom_matiere, created_at)
    ON <SCHEMA_PLACEHOLDER>.dim_matieres TO etl_source_reader_role;

  GRANT SELECT (niveau, cycle, ordre_niveau)
    ON <SCHEMA_PLACEHOLDER>.dim_niveau TO etl_source_reader_role;

  GRANT SELECT (code_evaluation, ordre_eval, semestre, libelle_evaluation, libelle_semestre, nature, coefficient_defaut, obligatoire, niveaux_concernes, description, created_at, updated_at)
    ON <SCHEMA_PLACEHOLDER>.dim_evaluations TO etl_source_reader_role;

  GRANT SELECT (semestre, ordre_semestre)
    ON <SCHEMA_PLACEHOLDER>.dim_semestre TO etl_source_reader_role;

  GRANT SELECT (annee_scolaire, annee_debut, annee_fin)
    ON <SCHEMA_PLACEHOLDER>.dim_annee_scolaire TO etl_source_reader_role;

  GRANT SELECT (id_etablissement, code_etablissement, nom_etablissement, ville, statut, cycle)
    ON <SCHEMA_PLACEHOLDER>.dim_etablissement TO etl_source_reader_role;

  -- Rappel : aucune colonne de nom, prenom, date de naissance, cohorte,
  -- statut_ebs, nouveau_arrivant ou dossier_ebs n'apparait ci-dessus,
  -- quelle que soit la table - cohorte/statut_ebs/nouveau_arrivant/
  -- dossier_ebs sont sous EXCLUSION EXPLICITE (voir tete de fichier,
  -- point 7) et 004-post-check.sql porte un controle dedie qui echoue si
  -- le role y accede un jour. code_massar EST accorde intentionnellement.
  -- Aucun GRANT sur une fonction SECURITY DEFINER. Aucun GRANT vers/depuis
  -- service_role.

-- Par defaut ce script se termine en ROLLBACK : une premiere execution
-- telle quelle, apres remplacement de <SCHEMA_PLACEHOLDER>, verifie que
-- chaque nom resolu existe reellement, sans rien changer (ON_ERROR_STOP +
-- transaction : un seul nom errone annule tout). Remplacer ROLLBACK par
-- COMMIT seulement apres cette verification a vide, et seulement par le
-- directeur de projet.
ROLLBACK;
-- COMMIT;
