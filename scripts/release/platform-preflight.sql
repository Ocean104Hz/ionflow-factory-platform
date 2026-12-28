-- Only for the verified 0002 baseline. Independent evidence of instance,
-- history and restore capability is required before any migration.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog,pg_temp;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $check$
BEGIN
  IF current_database() <> 'production' OR session_user <> 'platform_bootstrap_admin'
    OR current_user <> session_user OR current_setting('server_version_num')::int / 10000 <> 18
    OR NOT pg_has_role(current_user,'platform_admin_owner','SET')
    OR NOT EXISTS (SELECT FROM pg_namespace WHERE nspname='platform_admin'
                   AND nspowner='platform_admin_owner'::regrole)
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('platform_provisioning_worker_login',
        'platform_schema_provisioner','platform_schema_provisioner_login'))
  THEN RAISE EXCEPTION 'EXPECTED_0002_BASELINE'; END IF;
  -- 0003 creates roles and delegates only these two database privileges.
  -- Distinguish a missing grantor capability from a missing Worker edge.
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname=current_user AND rolcreaterole)
    OR NOT has_database_privilege(current_user,current_database(),'CREATE WITH GRANT OPTION')
    OR NOT has_database_privilege(current_user,current_database(),'CONNECT WITH GRANT OPTION')
    OR pg_has_role('platform_admin_app',current_user,'MEMBER')
  THEN RAISE EXCEPTION 'CHECK_BOOTSTRAP_AUTHORITY'; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles r JOIN pg_auth_members m ON r.oid=m.roleid
    WHERE r.rolname='platform_provisioning_worker' AND NOT (r.rolcanlogin OR r.rolinherit
      OR r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
      AND m.member=current_user::regrole AND m.admin_option AND NOT (m.inherit_option OR m.set_option))
    OR (SELECT count(*) FROM pg_auth_members
        WHERE roleid='platform_provisioning_worker'::regrole OR member='platform_provisioning_worker'::regrole) <> 1
    OR pg_has_role('platform_admin_app','platform_provisioning_worker','MEMBER')
    OR pg_has_role(current_user,'platform_provisioning_worker','SET')
    OR pg_has_role(current_user,'platform_provisioning_worker','USAGE')
  THEN RAISE EXCEPTION 'CHECK_0003_WORKER_MEMBERSHIP'; END IF;
  IF EXISTS (SELECT FROM pg_namespace n WHERE n.nspname !~ '^pg_'
      AND n.nspname NOT IN ('information_schema','platform_admin')
      AND has_schema_privilege('platform_provisioning_worker',n.oid,'USAGE,CREATE'))
    OR EXISTS (SELECT FROM pg_namespace n, LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
      WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
        AND a.grantee=0 AND a.privilege_type IN ('USAGE','CREATE'))
  THEN RAISE EXCEPTION 'CHECK_WORKER_WEB_AND_PUBLIC_GRANTS'; END IF;
END $check$;
SET LOCAL ROLE platform_admin_owner;
DO $check$
BEGIN
  IF to_regprocedure('platform_admin.claim_factory_job()') IS NOT NULL
    OR to_regclass('platform_admin.factory_suspensions') IS NOT NULL
    OR to_regclass('platform_admin.factory_cloud_operations') IS NOT NULL
    OR has_column_privilege('platform_admin_app','platform_admin.factories','status','UPDATE')
  THEN RAISE EXCEPTION 'EXPECTED_0002_BASELINE'; END IF;
  IF EXISTS (SELECT FROM platform_admin.factory_provisioning_jobs WHERE status IN ('PENDING','RUNNING'))
  THEN RAISE EXCEPTION 'REVIEW_QUEUE_AND_ADMIN_UID_BEFORE_UPGRADE'; END IF;
  IF NOT EXISTS (SELECT FROM pg_index WHERE indexrelid='platform_admin.factory_one_pending_job'::regclass
      AND indisunique AND indisvalid AND indrelid='platform_admin.factory_provisioning_jobs'::regclass)
    OR EXISTS (SELECT FROM platform_admin.factory_database_configs
      WHERE schema_name ~ '^factory_[a-f0-9]{32}$' AND
        (schema_name <> 'factory_'||replace(factory_id::text,'-','') OR secret_reference IS NULL
         OR secret_reference !~ ('^projects/[1-9][0-9]{5,19}/secrets/ionflow-'||schema_name||'-db/versions/[1-9][0-9]{0,18}$')))
  THEN RAISE EXCEPTION 'CHECK_PENDING_INDEX_AND_RUNTIME_REFERENCES'; END IF;
END $check$;
ROLLBACK;
