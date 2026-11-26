/*
 * Correction (Phase 7, en construisant la structure de chargement) : les
 * migrations 7/8 nommaient etl_loader_role directement dans les policies
 * owner_and_etl_write* ("Seuls edutrack_schema_owner ... et etl_loader_role
 * ont jamais un GRANT INSERT/UPDATE sur ces tables"). Ceci contredit deux
 * documents ecrits depuis : infra/bootstrap-roles.sql ("Ecrit dans la base
 * applicative via des fonctions de chargement dediees (Phase 7), jamais de
 * GRANT table direct non plus") et .env.example ("ecriture ... via
 * fonctions dediees"). etl_loader_role ne recevra donc JAMAIS de GRANT
 * table direct - meme principe que A1 pour app_role, applique ici a l'ETL.
 *
 * Consequence mecanique : une policy RLS nommant etl_loader_role sans que
 * ce role n'ait jamais le GRANT table sous-jacent est une policy morte -
 * "permission denied for table" survient avant meme que RLS soit consulte.
 * L'ecriture reelle passera par des fonctions SECURITY DEFINER possedees
 * par un nouveau role BYPASSRLS dedie (etl_loader_owner, migration
 * suivante) - qui n'a besoin d'AUCUNE policy puisque BYPASSRLS ignore RLS
 * entierement, y compris FORCE ROW LEVEL SECURITY.
 *
 * Seul edutrack_schema_owner reste nomme ici (migrations, fixtures de
 * test direct). IMPORTANT, trouvaille reelle (execution locale) : garder
 * les policies scopees PAR COMMANDE (INSERT/UPDATE/DELETE separement),
 * jamais les regrouper en une seule policy FOR ALL - c'est exactement la
 * fuite que la migration 8 avait corrigee ("owner_and_etl_write etait
 * FOR ALL, couvrait donc aussi SELECT ; une vue DEFINER-style evalue RLS
 * comme son proprietaire, la policy FOR ALL non restreinte s'appliquait
 * donc AUSSI en lecture et neutralisait le filtre par unite"). Une
 * premiere version de cette migration reintroduisait cette meme fuite en
 * fusionnant les trois policies en une seule FOR ALL - reproduite et
 * confirmee par execution (91 tests -> 15 echecs, vues renvoyant toutes
 * les unites), corrigee en revenant a trois policies par commande.
 */

exports.up = (pgm) => {
  pgm.sql(`
    DROP POLICY owner_and_etl_write ON classes;
    DROP POLICY owner_and_etl_write_update ON classes;
    DROP POLICY owner_and_etl_write_delete ON classes;
    DROP POLICY owner_and_etl_write ON periods;
    DROP POLICY owner_and_etl_write_update ON periods;
    DROP POLICY owner_and_etl_write_delete ON periods;
    DROP POLICY owner_and_etl_write ON grades;
    DROP POLICY owner_and_etl_write_update ON grades;
    DROP POLICY owner_and_etl_write_delete ON grades;
    DROP POLICY owner_and_etl_write ON student_averages;
    DROP POLICY owner_and_etl_write_update ON student_averages;
    DROP POLICY owner_and_etl_write_delete ON student_averages;

    CREATE POLICY owner_write ON classes
      FOR INSERT TO edutrack_schema_owner WITH CHECK (true);
    CREATE POLICY owner_write_update ON classes
      FOR UPDATE TO edutrack_schema_owner USING (true) WITH CHECK (true);
    CREATE POLICY owner_write_delete ON classes
      FOR DELETE TO edutrack_schema_owner USING (true);

    CREATE POLICY owner_write ON periods
      FOR INSERT TO edutrack_schema_owner WITH CHECK (true);
    CREATE POLICY owner_write_update ON periods
      FOR UPDATE TO edutrack_schema_owner USING (true) WITH CHECK (true);
    CREATE POLICY owner_write_delete ON periods
      FOR DELETE TO edutrack_schema_owner USING (true);

    CREATE POLICY owner_write ON grades
      FOR INSERT TO edutrack_schema_owner WITH CHECK (true);
    CREATE POLICY owner_write_update ON grades
      FOR UPDATE TO edutrack_schema_owner USING (true) WITH CHECK (true);
    CREATE POLICY owner_write_delete ON grades
      FOR DELETE TO edutrack_schema_owner USING (true);

    CREATE POLICY owner_write ON student_averages
      FOR INSERT TO edutrack_schema_owner WITH CHECK (true);
    CREATE POLICY owner_write_update ON student_averages
      FOR UPDATE TO edutrack_schema_owner USING (true) WITH CHECK (true);
    CREATE POLICY owner_write_delete ON student_averages
      FOR DELETE TO edutrack_schema_owner USING (true);
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP POLICY owner_write_delete ON student_averages;
    DROP POLICY owner_write_update ON student_averages;
    DROP POLICY owner_write ON student_averages;
    DROP POLICY owner_write_delete ON grades;
    DROP POLICY owner_write_update ON grades;
    DROP POLICY owner_write ON grades;
    DROP POLICY owner_write_delete ON periods;
    DROP POLICY owner_write_update ON periods;
    DROP POLICY owner_write ON periods;
    DROP POLICY owner_write_delete ON classes;
    DROP POLICY owner_write_update ON classes;
    DROP POLICY owner_write ON classes;

    CREATE POLICY owner_and_etl_write ON classes
      FOR INSERT TO edutrack_schema_owner, etl_loader_role WITH CHECK (true);
    CREATE POLICY owner_and_etl_write_update ON classes
      FOR UPDATE TO edutrack_schema_owner, etl_loader_role USING (true) WITH CHECK (true);
    CREATE POLICY owner_and_etl_write_delete ON classes
      FOR DELETE TO edutrack_schema_owner, etl_loader_role USING (true);

    CREATE POLICY owner_and_etl_write ON periods
      FOR INSERT TO edutrack_schema_owner, etl_loader_role WITH CHECK (true);
    CREATE POLICY owner_and_etl_write_update ON periods
      FOR UPDATE TO edutrack_schema_owner, etl_loader_role USING (true) WITH CHECK (true);
    CREATE POLICY owner_and_etl_write_delete ON periods
      FOR DELETE TO edutrack_schema_owner, etl_loader_role USING (true);

    CREATE POLICY owner_and_etl_write ON grades
      FOR INSERT TO edutrack_schema_owner, etl_loader_role WITH CHECK (true);
    CREATE POLICY owner_and_etl_write_update ON grades
      FOR UPDATE TO edutrack_schema_owner, etl_loader_role USING (true) WITH CHECK (true);
    CREATE POLICY owner_and_etl_write_delete ON grades
      FOR DELETE TO edutrack_schema_owner, etl_loader_role USING (true);

    CREATE POLICY owner_and_etl_write ON student_averages
      FOR INSERT TO edutrack_schema_owner, etl_loader_role WITH CHECK (true);
    CREATE POLICY owner_and_etl_write_update ON student_averages
      FOR UPDATE TO edutrack_schema_owner, etl_loader_role USING (true) WITH CHECK (true);
    CREATE POLICY owner_and_etl_write_delete ON student_averages
      FOR DELETE TO edutrack_schema_owner, etl_loader_role USING (true);
  `);
};
