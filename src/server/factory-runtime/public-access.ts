import "server-only";

// Static SQL only. Callers bind "guarded.id" to each already resolved role OID.
// Bare PUBLIC USAGE permits name lookup. Reject direct grants, untrusted DDL,
// effective object grants and executable routines (including SECURITY DEFINER).
// Standalone release SQL is checked for parity in 0003-impact.postgres.test.mjs.
export const unsafePublicAccess = `pub.nspowner <> 'pg_database_owner'::regrole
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
          AND has_function_privilege(guarded.id,proc.oid,'EXECUTE'))`;
