-- Least-privilege database roles (ASVS 13.2.2; PLAN section 12). Run once by
-- 10-roles.sh when the cluster is initialised, with psql variables
-- app_password and migrate_password.
--
--   mingrove_migrate  owns the schema; used only by the release migration job
--   mingrove_app      the web and worker containers: data access, no DDL

CREATE ROLE mingrove_migrate LOGIN PASSWORD :'migrate_password';
CREATE ROLE mingrove_app LOGIN PASSWORD :'app_password' CONNECTION LIMIT 40;

ALTER DATABASE mingrove OWNER TO mingrove_migrate;
REVOKE ALL ON DATABASE mingrove FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE mingrove TO mingrove_app;

\connect mingrove
ALTER SCHEMA public OWNER TO mingrove_migrate;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO mingrove_app;

-- Everything the migration role creates later is usable, not alterable.
ALTER DEFAULT PRIVILEGES FOR ROLE mingrove_migrate IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mingrove_app;
ALTER DEFAULT PRIVILEGES FOR ROLE mingrove_migrate IN SCHEMA public
    GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO mingrove_app;
ALTER DEFAULT PRIVILEGES FOR ROLE mingrove_migrate IN SCHEMA public
    GRANT EXECUTE ON FUNCTIONS TO mingrove_app;
