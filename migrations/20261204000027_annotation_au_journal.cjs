/*
 * Migration 27 - ANNOTER le journal d'une observation (decision du directeur de projet, 08/12/2026).
 *
 * « On ne reecrit pas un journal, on y ajoute. » Le journal des evenements est immuable (trigger observation_journal_immuable) ;
 * quand un fait doit etre consigne apres coup (origine reelle d'une fiche, erreur de saisie decouverte plus tard), le seul chemin
 * honnete est un NOUVEL evenement, date du jour de son ajout, qui designe la fiche et dit ce qu'il corrige sans rien modifier.
 *
 *  1. un nouveau type d'evenement : 'annotation' ;
 *  2. annotate_observation(fiche, acteur, motif, details) : ajoute cet evenement. Le motif est obligatoire. Execution reservee
 *     a edutrack_schema_owner (l'administration, comme grant_user_role) : ni app_role ni PUBLIC. L'acteur est celui qui ECRIT
 *     l'annotation (jamais l'auteur de la fiche par defaut) ; le motif et les details disent de qui il s'agit.
 *
 * Rien n'est supprime ni modifie : la table, ses triggers et ses policies sont inchanges. Fonction a app_functions_owner (ADR 0004).
 * Retour arriere = restauration de la sauvegarde.
 */
exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE observation_evenements DROP CONSTRAINT observation_evenements_type_check;
    ALTER TABLE observation_evenements ADD CONSTRAINT observation_evenements_type_check
      CHECK (type = ANY (ARRAY['creation', 'soumission', 'demande_reouverture', 'reouverture_autorisee', 'reouverture_refusee', 'annotation']));

    SET LOCAL ROLE app_functions_owner;
    CREATE FUNCTION annotate_observation(p_observation_id uuid, p_acteur_id uuid, p_motif text, p_details jsonb DEFAULT NULL)
    RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
    AS $$
    DECLARE
      v_id uuid;
    BEGIN
      IF p_motif IS NULL OR btrim(p_motif) = '' THEN RAISE EXCEPTION 'motif de l''annotation requis' USING ERRCODE = '22023'; END IF;
      IF p_acteur_id IS NULL THEN RAISE EXCEPTION 'acteur de l''annotation requis' USING ERRCODE = '22023'; END IF;
      -- fiche ou acteur inconnu : refus par les cles etrangeres (23503). La fonction ne lit pas observations : la securite par ligne ne la lui montre
      -- que pour l'utilisateur courant, et une annotation d'administration n'en a pas.
      INSERT INTO public.observation_evenements (observation_id, type, acteur_id, motif, details)
      VALUES (p_observation_id, 'annotation', p_acteur_id, p_motif, p_details)
      RETURNING id INTO v_id;
      RETURN v_id;
    END $$;
    REVOKE ALL ON FUNCTION annotate_observation(uuid, uuid, text, jsonb) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION annotate_observation(uuid, uuid, text, jsonb) TO edutrack_schema_owner;
    RESET ROLE; -- sans cela, l'insertion dans pgmigrations (meme transaction) se ferait sous app_functions_owner : refusee
  `);
};

exports.down = () => {
  throw new Error("Migration 27 : pas de retour arriere automatique. Restaurer la sauvegarde.");
};
