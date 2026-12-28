import "server-only";
import { unsafePublicAccess } from "../../factory-runtime/public-access.ts";
import type { PoolClient } from "pg";
import { roles, type JobKind } from "./job-pools.ts";

// Both role identifiers are compile-time constants. No role is taken from a
// request or selected by a database username supplied in the environment.
export async function activateJobRole(client: PoolClient, kind: JobKind) {
  const role = roles[kind];
  const login = role + "_login";
  const failure =
    kind === "worker"
      ? "PROVISIONING_DATABASE_IDENTITY_INVALID"
      : "PROVISIONER_IDENTITY_INVALID";
  await client.query("SET LOCAL search_path TO pg_catalog, pg_temp");
  const {
    rows: [state],
  } = await client.query(
    `
    SELECT current_user = session_user AND session_user = l.rolname
      AND current_database() = 'production'
      AND current_setting('server_version_num')::int / 10000 = 18
      AND l.rolcanlogin AND NOT l.rolcreaterole AND NOT r.rolcanlogin
      AND r.rolcreaterole = $3
      AND NOT (l.rolsuper OR l.rolcreatedb OR l.rolinherit OR l.rolbypassrls OR l.rolreplication
            OR r.rolsuper OR r.rolcreatedb OR r.rolinherit OR r.rolbypassrls OR r.rolreplication)
      AND NOT has_database_privilege(l.oid,current_database(),'CREATE')
      AND has_database_privilege(r.oid,current_database(),'CREATE') = $3
      AND NOT has_database_privilege(r.oid,current_database(),'CREATE WITH GRANT OPTION')
      AND NOT pg_has_role('platform_admin_app', r.oid, 'MEMBER')
      AND NOT pg_has_role('platform_admin_app', r.oid, 'MEMBER WITH ADMIN OPTION')
      AND NOT pg_has_role('platform_admin_app', l.oid, 'MEMBER WITH ADMIN OPTION')
      AND NOT pg_has_role(l.oid, r.oid, 'MEMBER WITH ADMIN OPTION')
      AND NOT pg_has_role(r.oid, 'platform_admin_owner', 'MEMBER')
      AND NOT pg_has_role(r.oid, 'foliar_fertilizer_owner', 'MEMBER')
      AND EXISTS (SELECT 1 FROM pg_auth_members m
        WHERE m.member=l.oid AND m.roleid=r.oid AND m.set_option
          AND NOT m.inherit_option AND NOT m.admin_option)
      AND NOT EXISTS (
        SELECT 1 FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid
        WHERE (m.member=l.oid AND (m.roleid<>r.oid OR m.inherit_option OR m.admin_option OR NOT m.set_option))
           OR (m.roleid IN (l.oid,r.oid) AND m.member<>l.oid AND NOT (
             m.member='platform_bootstrap_admin'::regrole AND m.admin_option
             AND NOT m.inherit_option AND NOT m.set_option))
           OR (m.member=r.oid AND NOT ($3 AND NOT m.inherit_option
             AND NOT (parent.rolsuper OR parent.rolinherit OR parent.rolcreatedb
                      OR parent.rolcreaterole OR parent.rolreplication OR parent.rolbypassrls) AND
             ((parent.rolname ~ '^factory_[a-f0-9]{32}_owner$' AND NOT parent.rolcanlogin)
               OR (parent.rolname ~ '^factory_[a-f0-9]{32}_app$' AND NOT parent.rolcanlogin AND NOT m.set_option)
               OR (parent.rolname ~ '^factory_[a-f0-9]{32}_login$' AND parent.rolcanlogin
                   AND m.admin_option AND NOT m.set_option))))
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_namespace n
        WHERE n.nspname !~ '^pg_' AND n.nspname NOT IN ('information_schema','public')
          AND (has_schema_privilege(l.oid,n.oid,'USAGE,CREATE')
            OR has_schema_privilege(r.oid,n.oid,'CREATE')
            OR (has_schema_privilege(r.oid,n.oid,'USAGE')
                AND ($3 OR n.nspname <> 'platform_admin')))
      ) AND NOT EXISTS (SELECT FROM pg_namespace pub CROSS JOIN (VALUES (l.oid),(r.oid)) guarded(id)
        WHERE pub.nspname='public' AND (${unsafePublicAccess})) AS valid
    FROM pg_roles l, pg_roles r WHERE l.rolname=$1 AND r.rolname=$2
  `,
    [login, role, kind === "provisioner"],
  );
  if (state?.valid !== true) throw new Error(failure);
  await client.query(`SET LOCAL ROLE "${role}"`);
  const {
    rows: [active],
  } = await client.query(
    "SELECT session_user = $1 AND current_user = $2 AS valid",
    [login, role],
  );
  if (active?.valid !== true) throw new Error(failure);
  if (kind === "worker") await checkWorkerGrants(client);
}

// After 0004 the worker may only read state and invoke guarded transitions.
async function checkWorkerGrants(client: PoolClient) {
  const {
    rows: [result],
  } = await client.query(`
    WITH registry AS (
      SELECT c.oid, c.relname, c.relowner FROM pg_class c
      WHERE c.relnamespace='platform_admin'::regnamespace AND c.relkind='r'
        AND c.relname IN ('factories','factory_provisioning_jobs','factory_database_configs',
                          'factory_audit_logs','platform_admins','factory_cloud_operations','factory_suspensions')
    ), api AS (
      SELECT * FROM pg_proc WHERE oid IN (
        'platform_admin.heartbeat_factory_job(uuid,uuid,integer,text)'::regprocedure,
        'platform_admin.cloud_operation(uuid,uuid,integer,text,text,text)'::regprocedure,
        'platform_admin.claim_factory_job()'::regprocedure,
        'platform_admin.factory_hub_approval(uuid,uuid,integer,text)'::regprocedure,
        'platform_admin.lock_factory_access(uuid,uuid,integer,text,text,text)'::regprocedure,
        'platform_admin.transition_factory_job(uuid,uuid,integer,text,text,text,text)'::regprocedure)
    )
    SELECT has_schema_privilege(current_user,'platform_admin','USAGE')
      AND NOT has_schema_privilege(current_user,'platform_admin','USAGE WITH GRANT OPTION')
      AND (SELECT nspowner FROM pg_namespace WHERE nspname='platform_admin')='platform_admin_owner'::regrole
      AND (SELECT count(*) FROM registry)=7 AND (SELECT count(*) FROM api)=6
      AND NOT EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='platform_admin'::regnamespace
        AND p.oid NOT IN (SELECT oid FROM api) AND has_function_privilege(p.oid,'EXECUTE'))
      AND NOT EXISTS (SELECT 1 FROM api WHERE NOT prosecdef OR proowner <> 'platform_admin_owner'::regrole
        OR NOT has_function_privilege(oid,'EXECUTE') OR has_function_privilege(oid,'EXECUTE WITH GRANT OPTION')
        OR has_function_privilege('platform_admin_app',oid,'EXECUTE')
        OR has_function_privilege(session_user,oid,'EXECUTE'))
      AND NOT EXISTS (
        SELECT 1 FROM registry r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE',
          'TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p
        WHERE r.relowner <> 'platform_admin_owner'::regrole
           OR has_table_privilege(r.oid,p) IS DISTINCT FROM (
             p='SELECT' AND r.relname IN ('factories','factory_provisioning_jobs','factory_database_configs'))
           OR has_table_privilege(r.oid,p || ' WITH GRANT OPTION')
      )
      AND NOT EXISTS (
        SELECT 1 FROM registry r JOIN pg_attribute a ON a.attrelid=r.oid
        CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p
        WHERE a.attnum>0 AND NOT a.attisdropped AND (
          has_column_privilege(r.oid,a.attnum,p || ' WITH GRANT OPTION')
          OR has_column_privilege(r.oid,a.attnum,p) IS DISTINCT FROM has_table_privilege(r.oid,p))
      ) AS valid
  `);
  if (result?.valid !== true) throw new Error("INVALID_WORKER_GRANTS");
}
