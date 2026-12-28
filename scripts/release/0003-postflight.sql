-- Immediately after 0003, before 0004. Independently verify the sandbox and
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

  -- The only required inbound edges are the two SET pairs and Worker ADMIN.
  -- Creator ADMIN grants on the three new roles may never convey SET or INHERIT.
  IF (SELECT count(*) FROM pg_auth_members WHERE roleid=worker AND member=bootstrap
      AND admin_option AND NOT (inherit_option OR set_option)) <> 1
     OR (SELECT count(*) FROM pg_auth_members WHERE roleid=worker OR member=worker) <> 2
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
       OR pg_has_role('platform_admin_app',r.oid,'MEMBER')))
     OR pg_has_role('platform_admin_app',bootstrap,'MEMBER')
     OR NOT has_schema_privilege(worker,'platform_admin','USAGE')
     OR has_schema_privilege(worker,'platform_admin','USAGE WITH GRANT OPTION')
     OR EXISTS (SELECT FROM pg_namespace n CROSS JOIN unnest(jobs) j(id)
         WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
         AND (has_schema_privilege(j.id,n.oid,'CREATE') OR
             (has_schema_privilege(j.id,n.oid,'USAGE')
              AND NOT (j.id=worker AND n.nspname='platform_admin'))))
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
