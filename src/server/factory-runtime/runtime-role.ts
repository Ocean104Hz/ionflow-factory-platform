import "server-only";
import { unsafePublicAccess } from "./public-access.ts";
import type { PoolClient } from "pg";
import type { FactoryDatabaseNames } from "../platform-admin/provisioning/factory-naming.ts";

// No inherited membership. Only the dedicated login may SET ROLE to the app.
// PostgreSQL grants the CREATEROLE creator ADMIN without SET or INHERIT.
export async function inspectRuntimeLogin(
  client: PoolClient,
  names: FactoryDatabaseNames,
) {
  const {
    rows: [row],
  } = await client.query(
    `
 SELECT current_database()='production' AND current_setting('server_version_num')::int/10000=18
   AND n.nspowner=o.oid AND l.rolcanlogin AND NOT a.rolcanlogin AND NOT o.rolcanlogin
   AND NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.oid IN (a.oid,l.oid,o.oid)
     AND (r.rolsuper OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls
       OR has_database_privilege(r.oid,current_database(),'CREATE')))
   AND has_schema_privilege(a.oid,n.oid,'USAGE')
   AND NOT has_schema_privilege(a.oid,n.oid,'CREATE,USAGE WITH GRANT OPTION')
   AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) acl
     WHERE acl.grantee NOT IN (o.oid,a.oid))
   AND NOT EXISTS (SELECT FROM pg_namespace pub CROSS JOIN (VALUES (l.oid),(a.oid),(o.oid)) guarded(id)
        WHERE pub.nspname='public' AND (${unsafePublicAccess}))
   AND NOT EXISTS(SELECT 1 FROM pg_namespace s WHERE s.nspname !~ '^pg_' AND s.nspname NOT IN ('information_schema','public')
     AND (has_schema_privilege(l.oid,s.oid,'USAGE,CREATE')
       OR (n.oid<>s.oid AND (has_schema_privilege(a.oid,s.oid,'USAGE,CREATE')
         OR has_schema_privilege(o.oid,s.oid,'USAGE,CREATE')))))
   AND EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=l.oid AND m.roleid=a.oid AND m.set_option)
   AND NOT pg_has_role(l.oid,a.oid,'MEMBER WITH ADMIN OPTION')
   AND EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=l.oid AND m.member='platform_schema_provisioner'::regrole AND m.admin_option)
   AND NOT EXISTS(SELECT 1 FROM pg_auth_members m
      WHERE (m.member IN (l.oid,a.oid) OR m.roleid IN (a.oid,l.oid)) AND NOT (
          (m.member=l.oid AND m.roleid=a.oid AND m.set_option AND NOT m.admin_option AND NOT m.inherit_option)
          OR (m.member='platform_schema_provisioner'::regrole AND m.roleid IN (l.oid,a.oid)
            AND m.admin_option AND NOT m.set_option AND NOT m.inherit_option)))
   AS valid
 FROM pg_roles l LEFT JOIN pg_roles a ON a.rolname=$2
 LEFT JOIN pg_namespace n ON n.nspname=$3 LEFT JOIN pg_roles o ON o.rolname=$4
 WHERE l.rolname=$1`,
    [
      names.schemaName + "_login",
      names.appRole,
      names.schemaName,
      names.ownerRole,
    ],
  );
  if (!row) return false;
  if (row.valid !== true) throw new Error("INVALID_FACTORY_RUNTIME_ROLE");
  return true;
}
