-- Only for the verified 0002 baseline. Independent evidence of instance,
-- history and restore capability is required before any migration.
-- This standalone check never holds a lock past ROLLBACK. Apply 0003-0008
-- only through platform-upgrade.mjs, which repeats it under transaction locks.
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
  THEN RAISE EXCEPTION 'CHECK_0003_WORKER_MEMBERSHIP'; END IF;
  IF EXISTS (SELECT FROM pg_namespace n WHERE n.nspname !~ '^pg_'
      AND n.nspname NOT IN ('information_schema','platform_admin','public')
      AND has_schema_privilege('platform_provisioning_worker',n.oid,'USAGE,CREATE'))
    OR EXISTS (SELECT FROM pg_namespace n, LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
      WHERE n.nspname !~ '^pg_' AND n.nspname NOT IN ('information_schema','public')
        AND a.grantee=0 AND a.privilege_type IN ('USAGE','CREATE'))
    OR EXISTS (SELECT FROM pg_namespace pub CROSS JOIN (VALUES ('platform_provisioning_worker'::regrole::oid)) guarded(id)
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
  -- Match the authorization predicates of 0004 + 0005 before their views
  -- exist. Reject the entire queue on ambiguous evidence, including NULLs.
  IF EXISTS (
    SELECT FROM platform_admin.factory_provisioning_jobs j
    LEFT JOIN platform_admin.factories f ON f.id=j.factory_id
    WHERE j.status='RUNNING' OR (j.status='PENDING' AND (
      j.current_step IS NULL AND j.started_at IS NULL AND j.completed_at IS NULL
      AND j.error_code IS NULL AND f.status='PROVISIONING'
      AND f.created_at=j.created_at AND f.updated_at=f.created_at
      AND btrim(f.admin_email)<>''
      AND NOT EXISTS (SELECT FROM platform_admin.factory_provisioning_jobs other
                      WHERE other.factory_id=f.id AND other.id<>j.id)
      AND NOT EXISTS (SELECT FROM platform_admin.factory_database_configs c WHERE c.factory_id=f.id)
      AND to_regnamespace('factory_'||replace(f.id::text,'-','')) IS NULL
      AND NOT EXISTS (SELECT FROM pg_roles r
                      WHERE r.rolname IN ('factory_'||replace(f.id::text,'-','')||'_owner',
                                          'factory_'||replace(f.id::text,'-','')||'_app',
                                          'factory_'||replace(f.id::text,'-','')||'_login'))
      AND (SELECT count(*)=1 AND count(*) FILTER (WHERE
             a.created_at=j.created_at AND u.is_active
             AND a.details->>'jobId'=j.id::text AND a.details->>'status'='PROVISIONING'
             AND a.details->>'code'=f.code AND a.details->>'name'=f.name
             AND a.details->>'adminEmail'=f.admin_email
             AND jsonb_typeof(a.details->'adminUid')='string'
             AND a.details->>'adminUid' ~ '^[a-zA-Z0-9_-]{1,128}$')=1
           FROM platform_admin.factory_audit_logs a
           LEFT JOIN platform_admin.platform_admins u ON u.firebase_uid=a.actor_uid
           WHERE a.factory_id=f.id AND a.action='FACTORY_CREATED')
    ) IS NOT TRUE)
  )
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
