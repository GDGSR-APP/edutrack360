/*
 * Prerequis mecanique a la "recharge complete de l'annee scolaire en
 * cours" decidee par le directeur de projet (2026-11-26,
 * docs/phase7/dossier-role-lecture-production.md, points 2/6) : sans
 * colonne de portee annee scolaire ni moyen de detecter les lignes
 * devenues obsoletes, un rechargement complet n'a aucun chemin
 * d'execution - ce serait soit un INSERT qui duplique a chaque run, soit
 * un UPSERT qui ne retire jamais une ligne disparue de la source.
 *
 * school_year : cle de portee du rechargement, correspond a
 * annee_scolaire au sens de la source (catalogue reel,
 * docs/phase7/catalogue-source.txt). Tables actuellement VIDES dans tout
 * environnement (aucune donnee chargee a ce jour) - NOT NULL direct, pas
 * de valeur par defaut a inventer pour des lignes qui n'existent pas.
 *
 * loaded_in_run_id : quelle execution ETL a ecrit/confirme cette ligne en
 * dernier. A la fin d'un run de rechargement complet pour une annee
 * scolaire donnee, toute ligne de cette annee dont loaded_in_run_id ne
 * correspond pas au run courant est obsolete (absente de la source a ce
 * run) et doit etre supprimee (migration suivante, fonction
 * finish_school_year_reload).
 *
 * Contrainte d'unicite : cle naturelle de rechargement (eleve x classe x
 * matiere x periode x annee scolaire) - permet un UPSERT idempotent
 * (charger deux fois la meme ligne source ne doit jamais la dupliquer).
 */

exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE grades
      ADD COLUMN school_year text NOT NULL,
      ADD COLUMN loaded_in_run_id uuid REFERENCES etl_load_runs(id);
    ALTER TABLE grades
      ADD CONSTRAINT grades_natural_key
      UNIQUE (student_code, class_id, subject_id, period_id, school_year);

    ALTER TABLE student_averages
      ADD COLUMN school_year text NOT NULL,
      ADD COLUMN loaded_in_run_id uuid REFERENCES etl_load_runs(id);
    ALTER TABLE student_averages
      ADD CONSTRAINT student_averages_natural_key
      UNIQUE (student_code, class_id, subject_id, period_id, school_year);
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    ALTER TABLE student_averages DROP CONSTRAINT student_averages_natural_key;
    ALTER TABLE student_averages DROP COLUMN loaded_in_run_id;
    ALTER TABLE student_averages DROP COLUMN school_year;

    ALTER TABLE grades DROP CONSTRAINT grades_natural_key;
    ALTER TABLE grades DROP COLUMN loaded_in_run_id;
    ALTER TABLE grades DROP COLUMN school_year;
  `);
};
