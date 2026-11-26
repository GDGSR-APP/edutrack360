-- Snapshot en LECTURE SEULE du catalogue de droits lies a
-- etl_source_reader_role - aucune modification. A executer par le
-- directeur de projet SUR LA BASE SOURCE, et a conserver (copier la
-- sortie) a quatre moments : avant le jour 1, apres le jour 2 (droits
-- accordes), et apres toute execution de 001a/001b (annulation) - pour
-- comparer un diff reel sur la source, comme celui deja fait localement
-- (docs/phase7/dossier-role-lecture-production.md, protocole de
-- verification). Ne couvre pas pg_database.datacl, pg_default_acl, ni
-- pg_type.typacl - voir la section "Limites" du dossier.

SELECT 'relacl' AS type, c.relname::text AS objet, c.relacl::text AS acl
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND c.relacl IS NOT NULL
UNION ALL
SELECT 'attacl', c.relname || '.' || a.attname, a.attacl::text
FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND a.attacl IS NOT NULL
UNION ALL
SELECT 'proacl', p.proname, p.proacl::text
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND p.proacl IS NOT NULL
UNION ALL
SELECT 'nspacl', n.nspname, n.nspacl::text
FROM pg_namespace n
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspacl IS NOT NULL
UNION ALL
SELECT 'authmember', me.rolname || '->' || r.rolname, 'member'
FROM pg_auth_members m JOIN pg_roles me ON me.oid = m.member JOIN pg_roles r ON r.oid = m.roleid
UNION ALL
SELECT 'role', rolname, rolname
FROM pg_roles WHERE rolname LIKE 'etl_source_reader_role%'
ORDER BY 1, 2;

-- Pre-controles complementaires, a executer une fois avant le jour 1
-- (lecture seule, sans effet) :
SELECT current_user, rolsuper, rolcreaterole FROM pg_roles WHERE rolname = current_user;
SHOW server_version;
SELECT evtname, evtevent, evtenabled FROM pg_event_trigger;
-- Un event trigger actif sur ddl_command_start/ddl_command_end pourrait
-- intercepter GRANT/REVOKE (Supabase en installe pour certains usages
-- internes - a verifier, pas a supposer absent).
