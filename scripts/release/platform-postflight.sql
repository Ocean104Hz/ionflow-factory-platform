-- Verify the complete 0008 catalog before enabling a job. No writes or job calls.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog,pg_temp;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $check$
BEGIN
  IF current_database() <> 'production' OR session_user <> 'platform_bootstrap_admin'
    OR current_user <> session_user OR current_setting('server_version_num')::int / 10000 <> 18
  THEN RAISE EXCEPTION 'UNEXPECTED_PLATFORM_TARGET'; END IF;
END $check$;
SET LOCAL ROLE platform_admin_owner;
DO $check$
DECLARE
  job_role text;
  api text;
  fn oid;
BEGIN
  FOREACH job_role IN ARRAY ARRAY['platform_provisioning_worker','platform_schema_provisioner'] LOOP
    IF NOT EXISTS (SELECT FROM pg_roles r JOIN pg_auth_members m ON r.oid=m.roleid
      JOIN pg_roles l ON l.oid=m.member
      WHERE r.rolname=job_role AND l.rolname=job_role||'_login'
      AND NOT (r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolcreatedb OR r.rolbypassrls OR r.rolreplication)
      AND r.rolcreaterole=(job_role='platform_schema_provisioner')
      AND l.rolcanlogin AND NOT (l.rolinherit OR l.rolsuper OR l.rolcreatedb OR l.rolcreaterole OR l.rolbypassrls OR l.rolreplication)
      AND m.set_option AND NOT (m.inherit_option OR m.admin_option))
      OR pg_has_role('platform_admin_app',job_role,'MEMBER')
      OR pg_has_role('platform_admin_app',job_role,'MEMBER WITH ADMIN OPTION')
      OR pg_has_role('platform_admin_app',job_role||'_login','MEMBER WITH ADMIN OPTION')
      OR pg_has_role(job_role||'_login',job_role,'MEMBER WITH ADMIN OPTION')
      OR pg_has_role('platform_admin_app',job_role||'_login','MEMBER')
      OR NOT has_schema_privilege('platform_provisioning_worker','platform_admin','USAGE')
      OR has_schema_privilege('platform_provisioning_worker','platform_admin','USAGE WITH GRANT OPTION')
      OR EXISTS (SELECT FROM pg_namespace n
        WHERE n.nspname !~ '^pg_' AND n.nspname NOT IN ('information_schema','public')
          AND (has_schema_privilege(job_role||'_login',n.oid,'USAGE,CREATE')
            OR has_schema_privilege(job_role,n.oid,'CREATE')
            OR (has_schema_privilege(job_role,n.oid,'USAGE')
              AND NOT (job_role='platform_provisioning_worker' AND n.nspname='platform_admin'))))
      OR EXISTS (SELECT FROM pg_namespace pub CROSS JOIN (VALUES (job_role::regrole::oid),((job_role||'_login')::regrole::oid)) guarded(id)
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
      OR has_database_privilege(job_role||'_login',current_database(),'CREATE')
    THEN RAISE EXCEPTION 'UNSAFE_JOB_IDENTITY'; END IF;
  END LOOP;
  FOREACH api IN ARRAY ARRAY['claim_factory_job()','transition_factory_job(uuid,uuid,int,text,text,text,text)',
    'lock_factory_access(uuid,uuid,int,text,text,text)','factory_hub_approval(uuid,uuid,int,text)',
    'heartbeat_factory_job(uuid,uuid,int,text)','cloud_operation(uuid,uuid,int,text,text,text)'] LOOP
    fn := ('platform_admin.'||api)::regprocedure;
    IF NOT EXISTS (SELECT FROM pg_proc WHERE oid=fn AND prosecdef AND proowner=current_user::regrole)
      OR NOT has_function_privilege('platform_provisioning_worker',fn,'EXECUTE')
      OR has_function_privilege('platform_admin_app',fn,'EXECUTE')
    THEN RAISE EXCEPTION 'UNSAFE_WORKER_API %',api; END IF;
  END LOOP;
  IF has_any_column_privilege('platform_provisioning_worker','platform_admin.factory_provisioning_jobs','UPDATE')
    OR has_any_column_privilege('platform_provisioning_worker','platform_admin.factories','UPDATE')
    OR has_column_privilege('platform_admin_app','platform_admin.factories','status','UPDATE')
    OR NOT has_function_privilege('platform_admin_app','platform_admin.set_factory_suspended(uuid,text,boolean,timestamptz)','EXECUTE')
    OR has_any_column_privilege('platform_admin_app','platform_admin.factory_cloud_operations','SELECT,INSERT,UPDATE')
    OR has_any_column_privilege('platform_provisioning_worker','platform_admin.factory_cloud_operations','SELECT,INSERT,UPDATE')
    OR NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='platform_admin.factory_database_configs'::regclass
      AND conname='factory_runtime_secret_reference' AND convalidated)
    OR (SELECT count(*) FROM pg_trigger WHERE tgenabled IN ('O','A') AND NOT tgisinternal AND
       ((tgrelid='platform_admin.factory_database_configs'::regclass AND tgname='factory_credential_guard'
         AND tgfoid='platform_admin.guard_factory_credential()'::regprocedure)
        OR (tgrelid='platform_admin.factory_suspensions'::regclass AND tgname='factory_rotation_guard'
         AND tgfoid='platform_admin.guard_factory_rotation()'::regprocedure))) <> 2
  THEN RAISE EXCEPTION 'CHECK_REGISTRY_ACL_AND_GUARDS'; END IF;
END $check$;
ROLLBACK;
