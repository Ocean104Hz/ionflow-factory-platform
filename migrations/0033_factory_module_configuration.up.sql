BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SELECT pg_advisory_xact_lock(hashtext('foliar_fertilizer'),hashtext('0033_factory_module_configuration'));
DO $$
BEGIN
 IF current_database()<>'production' OR current_user<>'foliar_fertilizer_owner'
 OR session_user<>current_user
 OR NOT EXISTS (SELECT FROM pg_namespace WHERE nspname='foliar_fertilizer' AND nspowner=current_user::regrole)
 OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='foliar_fertilizer_app' AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls))
 OR pg_has_role('foliar_fertilizer_app',current_user,'MEMBER')
 OR has_schema_privilege('foliar_fertilizer_app','foliar_fertilizer','CREATE')
 OR (SELECT count(*) FROM pg_class WHERE relnamespace='foliar_fertilizer'::regnamespace
 AND relkind='r' AND relowner=current_user::regrole AND relname IN
 ('companies','factories','app_modules','app_role_modules','user_factory_access','user_factory_roles',
 'platform_admins','factory_settings','factory_management_audit_logs'))<>9
 THEN RAISE EXCEPTION 'Unexpected target or missing management foundation'; END IF;
END $$;

CREATE TABLE foliar_fertilizer.factory_modules (
 factory_id uuid NOT NULL REFERENCES foliar_fertilizer.factories(id) ON DELETE RESTRICT,
 module_key text NOT NULL REFERENCES foliar_fertilizer.app_modules(module_key) ON DELETE RESTRICT,
 is_enabled boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(factory_id,module_key)
);
CREATE INDEX factory_modules_module_idx ON foliar_fertilizer.factory_modules(module_key);
REVOKE ALL ON foliar_fertilizer.factory_modules FROM PUBLIC,foliar_fertilizer_app;
DO $$
BEGIN
 IF EXISTS (SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
 WHERE c.oid='foliar_fertilizer.factory_modules'::regclass AND a.grantee<>c.relowner)
 THEN RAISE EXCEPTION 'Unexpected factory module grants'; END IF;
END $$;
COMMIT;
