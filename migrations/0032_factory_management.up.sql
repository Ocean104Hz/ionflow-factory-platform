BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT pg_advisory_xact_lock(hashtext('foliar_fertilizer'),hashtext('0032_factory_management'));

DO $$
BEGIN
 IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR session_user <> current_user OR NOT EXISTS (SELECT FROM pg_namespace
      WHERE nspname='foliar_fertilizer' AND nspowner=current_user::regrole)
    OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='foliar_fertilizer_app'
      AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls))
    OR pg_has_role('foliar_fertilizer_app',current_user,'MEMBER')
    OR has_schema_privilege('foliar_fertilizer_app','foliar_fertilizer','CREATE')
    OR (SELECT count(*) FROM pg_class WHERE relnamespace='foliar_fertilizer'::regnamespace
      AND relkind='r' AND relowner=current_user::regrole AND relname IN
      ('companies','factories','user_factory_access','user_factory_roles')
      AND has_table_privilege('foliar_fertilizer_app',oid,'SELECT')
      AND NOT has_table_privilege('foliar_fertilizer_app',oid,'INSERT,UPDATE,DELETE,TRUNCATE')) <> 4
 THEN RAISE EXCEPTION 'Invalid management baseline'; END IF;
END $$;

CREATE TABLE foliar_fertilizer.platform_admins (
 user_id bigint PRIMARY KEY REFERENCES foliar_fertilizer.app_users(id) ON DELETE RESTRICT,
 is_active boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE foliar_fertilizer.factory_settings (
 factory_id uuid PRIMARY KEY REFERENCES foliar_fertilizer.factories(id) ON DELETE RESTRICT,
 timezone text NOT NULL DEFAULT 'Asia/Bangkok' CHECK (timezone IN ('Asia/Bangkok','Asia/Singapore','Asia/Tokyo','UTC')),
 primary_color text NOT NULL DEFAULT '#176c65' CHECK (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE foliar_fertilizer.factory_management_audit_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_user_id bigint NOT NULL REFERENCES foliar_fertilizer.app_users(id) ON DELETE RESTRICT,
 action text NOT NULL CHECK (action IN ('create','update')),
 target_type text NOT NULL CHECK (target_type IN ('company','factory','settings','member')),
 target_id text NOT NULL CHECK (length(target_id) BETWEEN 1 AND 64),
 company_id uuid NOT NULL REFERENCES foliar_fertilizer.companies(id) ON DELETE RESTRICT,
 factory_id uuid REFERENCES foliar_fertilizer.factories(id) ON DELETE RESTRICT,
 before_data jsonb CHECK (jsonb_typeof(before_data)='object'),
 after_data jsonb NOT NULL CHECK (jsonb_typeof(after_data)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK ((target_type='company') = (factory_id IS NULL))
);
CREATE INDEX management_audit_factory_idx ON foliar_fertilizer.factory_management_audit_logs(factory_id,created_at DESC);
CREATE INDEX management_audit_company_idx ON foliar_fertilizer.factory_management_audit_logs(company_id,created_at DESC);

REVOKE ALL ON foliar_fertilizer.platform_admins,foliar_fertilizer.factory_settings,
 foliar_fertilizer.factory_management_audit_logs FROM PUBLIC,foliar_fertilizer_app;
DO $$
BEGIN
 IF EXISTS (SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
 WHERE c.relnamespace='foliar_fertilizer'::regnamespace AND c.relname IN
 ('platform_admins','factory_settings','factory_management_audit_logs')
 AND a.grantee<>c.relowner) THEN RAISE EXCEPTION 'Unexpected management grants'; END IF;
END $$;
COMMIT;
