-- Immediately after 0003, before 0004. Independently verify the target and
-- exact Cloud SQL minor version first. This read-only check also runs on local PG18.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog,pg_temp;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

DO $check$
DECLARE
  worker oid := 'platform_provisioning_worker'::regrole;
  provisioner oid := 'platform_schema_provisioner'::regrole;
  bootstrap oid := 'platform_bootstrap_admin'::regrole;
  jobs oid[] := ARRAY[worker,provisioner,'platform_provisioning_worker_login'::regrole,
                      'platform_schema_provisioner_login'::regrole];
BEGIN
  IF current_database() <> 'production' OR session_user <> 'platform_bootstrap_admin'
     OR current_user <> session_user OR current_setting('server_version_num')::int / 10000 <> 18
     OR pg_is_in_recovery() OR EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
       WHERE n.nspname='platform_admin' AND p.proname='claim_factory_job')
  THEN RAISE EXCEPTION 'EXPECTED_0003_PRIMARY_AND_BOOTSTRAP'; END IF;

  -- The two SET pairs must exist. Any bootstrap edge must remain ADMIN only.
  IF NOT pg_has_role(bootstrap,worker,'MEMBER WITH ADMIN OPTION')
     OR (SELECT count(*) FROM pg_auth_members WHERE member=ANY(jobs)) <> 2
     OR EXISTS (SELECT FROM pg_roles r WHERE r.oid IN (worker,provisioner)
         AND (SELECT count(*) FROM pg_auth_members m JOIN pg_roles l ON l.oid=m.member
              WHERE m.roleid=r.oid AND l.rolname=r.rolname||'_login'
              AND m.set_option AND NOT (m.inherit_option OR m.admin_option)) <> 1)
     OR EXISTS (SELECT FROM pg_auth_members WHERE roleid=ANY(jobs) AND NOT (member=ANY(jobs))
         AND (member<>bootstrap OR NOT admin_option OR inherit_option OR set_option))
     OR EXISTS (SELECT FROM pg_auth_members WHERE roleid=ANY(jobs) AND member=bootstrap
                GROUP BY roleid HAVING count(*)>1)
  THEN RAISE EXCEPTION 'CHECK_0003_JOB_MEMBERSHIPS'; END IF;

  IF EXISTS (SELECT FROM pg_roles r WHERE r.oid=ANY(jobs) AND (
       r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls
       OR r.rolcanlogin <> (r.oid NOT IN (worker,provisioner))
       OR r.rolcreaterole <> (r.oid=provisioner)
       OR has_database_privilege(r.oid,current_database(),'CREATE') <> (r.oid=provisioner)
       OR (r.rolcanlogin AND NOT has_database_privilege(r.oid,current_database(),'CONNECT'))
       OR pg_has_role(bootstrap,r.oid,'SET') OR pg_has_role(bootstrap,r.oid,'USAGE')
       OR pg_has_role('platform_admin_app',r.oid,'MEMBER WITH ADMIN OPTION')
       OR (r.rolcanlogin AND pg_has_role(r.oid,
         CASE WHEN r.rolname='platform_provisioning_worker_login' THEN worker ELSE provisioner END,
         'MEMBER WITH ADMIN OPTION'))
       OR pg_has_role('platform_admin_app',r.oid,'MEMBER')))
     OR pg_has_role('platform_admin_app',bootstrap,'MEMBER')
     OR NOT has_schema_privilege(worker,'platform_admin','USAGE')
     OR has_schema_privilege(worker,'platform_admin','USAGE WITH GRANT OPTION')
     OR EXISTS (SELECT FROM pg_namespace n CROSS JOIN unnest(jobs) j(id)
         WHERE n.nspname !~ '^pg_' AND n.nspname NOT IN ('information_schema','public')
         AND (has_schema_privilege(j.id,n.oid,'CREATE') OR
             (has_schema_privilege(j.id,n.oid,'USAGE')
              AND NOT (j.id=worker AND n.nspname='platform_admin'))))
     OR EXISTS (SELECT FROM pg_namespace pub CROSS JOIN unnest(jobs) guarded(id)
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
  THEN RAISE EXCEPTION 'CHECK_0003_JOB_ACCESS'; END IF;
END $check$;

-- Compare recorded grantors to the approved change, including automatic grants.
SELECT current_setting('transaction_read_only') AS ro, r.rolname AS granted_role,
       m.member::regrole AS recipient, m.grantor::regrole AS grantor,
       m.admin_option,m.inherit_option,m.set_option
FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid
WHERE r.rolname IN ('platform_provisioning_worker','platform_schema_provisioner',
                    'platform_provisioning_worker_login','platform_schema_provisioner_login')
ORDER BY r.rolname,m.member;
ROLLBACK;
