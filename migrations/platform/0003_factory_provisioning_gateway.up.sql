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

  -- Authority to delegate is required. A provider may report effective ADMIN
  -- without a direct edge. Never accept an extra member, SET or inheritance.
  IF NOT EXISTS (SELECT FROM pg_roles r WHERE r.rolname='platform_provisioning_worker'
      AND NOT (r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolcreaterole
        OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
      AND pg_has_role(current_user,r.oid,'MEMBER WITH ADMIN OPTION')
      AND NOT pg_has_role(current_user,r.oid,'SET') AND NOT pg_has_role(current_user,r.oid,'USAGE')
      AND NOT pg_has_role('platform_admin_app',r.oid,'MEMBER')
      AND NOT pg_has_role('platform_admin_app',r.oid,'MEMBER WITH ADMIN OPTION'))
    OR EXISTS (SELECT FROM pg_auth_members m
      WHERE m.member='platform_provisioning_worker'::regrole
        OR (m.roleid='platform_provisioning_worker'::regrole AND
          (m.member<>current_user::regrole OR NOT m.admin_option OR m.inherit_option OR m.set_option)))
    OR (SELECT count(*) FROM pg_auth_members WHERE roleid='platform_provisioning_worker'::regrole)>1
    OR pg_has_role('platform_admin_app',current_user,'MEMBER')
  THEN RAISE EXCEPTION 'INVALID_WORKER_MEMBERSHIP'; END IF;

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
      OR (SELECT count(*) FROM pg_auth_members WHERE member=principal::regrole) <> 1
      OR pg_has_role(principal,job_role,'MEMBER WITH ADMIN OPTION')
      OR pg_has_role('platform_admin_app',job_role,'MEMBER WITH ADMIN OPTION')
      OR pg_has_role('platform_admin_app',principal,'MEMBER WITH ADMIN OPTION')
      OR pg_has_role('platform_admin_app', job_role, 'MEMBER')
      OR pg_has_role('platform_admin_app', principal, 'MEMBER')
      OR pg_has_role(job_role, 'foliar_fertilizer_owner', 'MEMBER')
      OR pg_has_role(job_role, 'platform_admin_owner', 'MEMBER')
      OR EXISTS (
        SELECT 1 FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname NOT IN ('information_schema','public')
        AND (has_schema_privilege(principal,n.oid,'USAGE,CREATE')
          OR (NOT (job_role = 'platform_provisioning_worker' AND n.nspname = 'platform_admin')
              AND has_schema_privilege(job_role,n.oid,'USAGE,CREATE')))
      )
      OR EXISTS (SELECT FROM pg_namespace pub CROSS JOIN (VALUES (job_role::regrole::oid),(principal::regrole::oid)) guarded(id)
      WHERE pub.nspname='public' AND (pub.nspowner <> 'pg_database_owner'::regrole
        OR has_schema_privilege(guarded.id,pub.oid,'CREATE,USAGE WITH GRANT OPTION')
        OR EXISTS (SELECT FROM aclexplode(coalesce(pub.nspacl,acldefault('n',pub.nspowner))) acl
          WHERE acl.grantee=guarded.id OR (acl.privilege_type='CREATE'
            AND acl.grantee<>pub.nspowner
            AND acl.grantee IS DISTINCT FROM to_regrole('cloudsqlsuperuser')::oid))
        OR EXISTS (SELECT FROM pg_class obj WHERE obj.relnamespace=pub.oid AND
          CASE WHEN obj.relkind='S' THEN has_sequence_privilege(guarded.id,obj.oid,'USAGE,SELECT,UPDATE')
               WHEN obj.relkind IN ('r','p','v','m','f') THEN
                 has_table_privilege(guarded.id,obj.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
                 OR has_any_column_privilege(guarded.id,obj.oid,'SELECT,INSERT,UPDATE,REFERENCES')
               ELSE false END)
        OR EXISTS (SELECT FROM pg_proc proc WHERE proc.pronamespace=pub.oid
          AND has_function_privilege(guarded.id,proc.oid,'EXECUTE'))))
    THEN RAISE EXCEPTION 'UNSAFE_PROVISIONING_GRANTS'; END IF;
  END LOOP;
  IF NOT has_database_privilege('platform_schema_provisioner',current_database(),'CREATE')
    OR pg_has_role('platform_provisioning_worker_login','platform_schema_provisioner','MEMBER')
    OR pg_has_role('platform_schema_provisioner_login','platform_provisioning_worker','MEMBER')
  THEN RAISE EXCEPTION 'INVALID_PROVISIONING_BOUNDARY'; END IF;
END $$;
COMMIT;
