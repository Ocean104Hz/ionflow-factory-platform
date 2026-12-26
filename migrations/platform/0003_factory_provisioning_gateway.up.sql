BEGIN;
SET LOCAL search_path TO pg_catalog, pg_temp;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT pg_advisory_xact_lock(hashtextextended('platform_admin/0003', 0));

-- Bootstrap only. Abort on drift. Never adopt roles or change shared PUBLIC grants.
DO $$
BEGIN
  IF current_database() <> 'production' OR session_user <> 'platform_bootstrap_admin'
     OR current_user <> session_user OR current_setting('server_version_num')::int / 10000 <> 18
  THEN RAISE EXCEPTION 'INVALID_BOOTSTRAP_TARGET'; END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN (
    'platform_schema_provisioner', 'platform_provisioning_worker_login',
    'platform_schema_provisioner_login'
  )) THEN RAISE EXCEPTION 'PROVISIONING_IDENTITY_ALREADY_EXISTS'; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_roles r JOIN pg_auth_members m ON m.roleid = r.oid
    WHERE r.rolname = 'platform_provisioning_worker'
      AND NOT (r.rolcanlogin OR r.rolsuper OR r.rolinherit OR r.rolcreaterole
        OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
      AND m.member = current_user::regrole AND m.admin_option
      AND NOT (m.inherit_option OR m.set_option)
  ) OR EXISTS (
    SELECT 1 FROM pg_auth_members
    WHERE member = 'platform_provisioning_worker'::regrole OR
      (roleid = 'platform_provisioning_worker'::regrole AND member <> current_user::regrole)
  ) THEN RAISE EXCEPTION 'INVALID_WORKER_MEMBERSHIP'; END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'platform_admin'
                 AND nspowner = 'platform_admin_owner'::regrole)
     OR (SELECT count(*) FROM pg_class WHERE relnamespace = 'platform_admin'::regnamespace
         AND relowner = 'platform_admin_owner'::regrole AND relkind = 'r'
         AND relname IN ('factories','factory_provisioning_jobs','factory_database_configs',
                         'factory_audit_logs','platform_admins')) <> 5
     OR NOT has_schema_privilege('platform_provisioning_worker','platform_admin','USAGE')
     OR has_schema_privilege('platform_provisioning_worker','platform_admin','CREATE')
     OR has_schema_privilege('platform_provisioning_worker','platform_admin','USAGE WITH GRANT OPTION')
     OR has_database_privilege('platform_provisioning_worker',current_database(),'CREATE')
     OR EXISTS (
        SELECT 1 FROM pg_class c CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE',
          'TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p
        WHERE c.relnamespace = 'platform_admin'::regnamespace AND c.relkind='r'
          AND (has_table_privilege('platform_provisioning_worker',c.oid,p) IS DISTINCT FROM (
            (p='SELECT' AND c.relname IN ('factories','factory_provisioning_jobs','factory_database_configs'))
            OR (p='INSERT' AND c.relname IN ('factory_database_configs','factory_audit_logs')))
            OR has_table_privilege('platform_provisioning_worker',c.oid,p || ' WITH GRANT OPTION')))
     OR EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_attribute a ON c.oid=a.attrelid
        CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p
        WHERE c.relnamespace = 'platform_admin'::regnamespace AND c.relkind='r'
          AND a.attnum>0 AND NOT a.attisdropped AND (
            has_column_privilege('platform_provisioning_worker',c.oid,a.attnum,p || ' WITH GRANT OPTION')
            OR has_column_privilege('platform_provisioning_worker',c.oid,a.attnum,p) IS DISTINCT FROM (
              has_table_privilege('platform_provisioning_worker',c.oid,p) OR (p='UPDATE' AND (
                (c.relname='factories' AND a.attname IN ('status','updated_at'))
                OR (c.relname='factory_provisioning_jobs' AND a.attname IN
                  ('status','current_step','error_code','started_at','completed_at')))))))
  THEN RAISE EXCEPTION 'PLATFORM_PREREQUISITES_INVALID'; END IF;
END $$;

CREATE ROLE platform_schema_provisioner NOLOGIN NOINHERIT CREATEROLE
  NOSUPERUSER NOCREATEDB NOREPLICATION NOBYPASSRLS;
GRANT CREATE ON DATABASE production TO platform_schema_provisioner;

-- Password authentication stays unavailable until secrets are supplied separately.
CREATE ROLE platform_provisioning_worker_login LOGIN PASSWORD NULL NOINHERIT
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE platform_schema_provisioner_login LOGIN PASSWORD NULL NOINHERIT
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT CONNECT ON DATABASE production TO
  platform_provisioning_worker_login, platform_schema_provisioner_login;
GRANT platform_provisioning_worker TO platform_provisioning_worker_login
  WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;
GRANT platform_schema_provisioner TO platform_schema_provisioner_login
  WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;

DO $$
DECLARE
  principal name;
  job_role name;
BEGIN
  FOREACH job_role IN ARRAY ARRAY['platform_provisioning_worker','platform_schema_provisioner'] LOOP
    principal := job_role || '_login';
    IF NOT EXISTS (
      SELECT 1 FROM pg_auth_members WHERE member = principal::regrole AND roleid = job_role::regrole
        AND set_option AND NOT inherit_option AND NOT admin_option
    ) OR NOT has_database_privilege(principal, current_database(), 'CONNECT')
      OR has_database_privilege(principal, current_database(), 'CREATE')
      OR pg_has_role('platform_admin_app', job_role, 'MEMBER')
      OR pg_has_role('platform_admin_app', principal, 'MEMBER')
      OR pg_has_role(job_role, 'foliar_fertilizer_owner', 'MEMBER')
      OR pg_has_role(job_role, 'platform_admin_owner', 'MEMBER')
      OR EXISTS (
        SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
        AND (has_schema_privilege(principal,n.oid,'USAGE,CREATE')
          OR (NOT (job_role = 'platform_provisioning_worker' AND n.nspname = 'platform_admin')
              AND has_schema_privilege(job_role,n.oid,'USAGE,CREATE')))
      )
    THEN RAISE EXCEPTION 'UNSAFE_PROVISIONING_GRANTS'; END IF;
  END LOOP;
  IF NOT has_database_privilege('platform_schema_provisioner',current_database(),'CREATE')
    OR pg_has_role('platform_provisioning_worker_login','platform_schema_provisioner','MEMBER')
    OR pg_has_role('platform_schema_provisioner_login','platform_provisioning_worker','MEMBER')
  THEN RAISE EXCEPTION 'INVALID_PROVISIONING_BOUNDARY'; END IF;
END $$;
COMMIT;
