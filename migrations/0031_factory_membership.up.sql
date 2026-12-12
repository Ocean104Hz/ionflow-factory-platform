BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT pg_advisory_xact_lock(hashtext('foliar_fertilizer'), hashtext('0031_factory_membership'));

DO $preflight$
BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
     OR session_user <> current_user
     OR NOT EXISTS (SELECT FROM pg_namespace WHERE nspname='foliar_fertilizer'
                    AND nspowner=current_user::regrole)
     OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='foliar_fertilizer_app'
                    AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls))
     OR has_schema_privilege('foliar_fertilizer_app','foliar_fertilizer','CREATE')
     OR pg_has_role('foliar_fertilizer_app',current_user,'MEMBER')
     OR EXISTS (
       SELECT FROM (VALUES ('app_users','bigint'), ('app_roles','bigint'),
                           ('companies','uuid'), ('factories','uuid')) AS required(tbl,typ)
       WHERE NOT EXISTS (
         SELECT FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid
         WHERE c.relnamespace='foliar_fertilizer'::regnamespace AND c.relname=required.tbl
           AND c.relkind='r' AND c.relowner=current_user::regrole
           AND a.attname='id' AND a.atttypid=required.typ::regtype
           AND a.attnotnull AND NOT a.attisdropped
       )
     ) THEN
    RAISE EXCEPTION 'Unexpected membership migration target, privileges or identity types';
  END IF;
END
$preflight$;

CREATE TABLE foliar_fertilizer.user_factory_access (
  user_id bigint NOT NULL REFERENCES foliar_fertilizer.app_users(id) ON DELETE RESTRICT,
  factory_id uuid NOT NULL REFERENCES foliar_fertilizer.factories(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, factory_id)
);
CREATE INDEX user_factory_access_factory_idx ON foliar_fertilizer.user_factory_access(factory_id, user_id);

CREATE TABLE foliar_fertilizer.user_factory_roles (
  user_id bigint NOT NULL,
  factory_id uuid NOT NULL,
  role_id bigint NOT NULL REFERENCES foliar_fertilizer.app_roles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, factory_id, role_id),
  FOREIGN KEY (user_id, factory_id)
    REFERENCES foliar_fertilizer.user_factory_access(user_id, factory_id) ON DELETE RESTRICT
);
CREATE INDEX user_factory_roles_role_idx ON foliar_fertilizer.user_factory_roles(role_id);

REVOKE ALL ON foliar_fertilizer.user_factory_access, foliar_fertilizer.user_factory_roles
  FROM PUBLIC, foliar_fertilizer_app;
GRANT SELECT ON foliar_fertilizer.user_factory_access, foliar_fertilizer.user_factory_roles
  TO foliar_fertilizer_app;

DO $postflight$
DECLARE
  target regclass;
BEGIN
  FOREACH target IN ARRAY ARRAY['foliar_fertilizer.user_factory_access'::regclass,
                                'foliar_fertilizer.user_factory_roles'::regclass] LOOP
    IF NOT has_table_privilege('foliar_fertilizer_app', target, 'SELECT')
       OR has_table_privilege('foliar_fertilizer_app', target,
          'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
       OR EXISTS (
         SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
         WHERE c.oid=target AND a.grantee<>c.relowner
           AND (a.grantee<>'foliar_fertilizer_app'::regrole OR a.is_grantable OR a.privilege_type<>'SELECT')
       ) THEN
      RAISE EXCEPTION 'Unexpected access to %', target;
    END IF;
  END LOOP;
END
$postflight$;
COMMIT;
