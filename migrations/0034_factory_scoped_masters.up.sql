BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SELECT pg_advisory_xact_lock(hashtext('foliar_fertilizer'),hashtext('0034_factory_scoped_masters'));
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
 'factory_modules','app_users','platform_admins','factory_settings','factory_management_audit_logs'))<>11
 THEN RAISE EXCEPTION 'Unexpected target or missing management foundation'; END IF;
END $$;

CREATE TABLE foliar_fertilizer.factory_scoped_masters(
 factory_id uuid NOT NULL REFERENCES foliar_fertilizer.factories(id),
 id text NOT NULL CHECK(id ~ '^[a-zA-Z0-9_-]{1,100}$'),
 kind text NOT NULL CHECK(kind IN ('sites','warehouses')),
 code text NOT NULL CHECK(code ~ '^[a-zA-Z0-9_-]{1,30}$'),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 name text GENERATED ALWAYS AS (payload->>'name') STORED NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),
 active boolean GENERATED ALWAYS AS ((payload->>'active')::boolean) STORED NOT NULL,
 parent_id text GENERATED ALWAYS AS (nullif(payload->>'parentId','')) STORED,
 parent_kind text GENERATED ALWAYS AS ('sites'::text) STORED,
 source_ref text NOT NULL UNIQUE CHECK(btrim(source_ref)<>''),
 created_at timestamptz NOT NULL DEFAULT now(),
 version bigint NOT NULL CHECK(version>0),
 updated_at timestamptz NOT NULL,
 PRIMARY KEY(factory_id,id),
 UNIQUE(factory_id,kind,id),
 CHECK ((payload @> jsonb_build_object('id',id,'kind',kind,'code',code,'typeId','')
 AND jsonb_typeof(payload->'parentId')='string' AND jsonb_typeof(payload->'active')='boolean'
 AND jsonb_typeof(payload->'name')='string') IS TRUE),
 CHECK(kind='warehouses' OR parent_id IS NULL),
 FOREIGN KEY(factory_id,parent_kind,parent_id) REFERENCES foliar_fertilizer.factory_scoped_masters(factory_id,kind,id)
);
CREATE UNIQUE INDEX factory_scoped_masters_code_idx ON foliar_fertilizer.factory_scoped_masters(factory_id,kind,upper(code));
ALTER TABLE foliar_fertilizer.factory_scoped_masters ENABLE ROW LEVEL SECURITY;
ALTER TABLE foliar_fertilizer.factory_scoped_masters FORCE ROW LEVEL SECURITY;

-- Immutable ownership and source identity even during subsequent maintenance.
CREATE FUNCTION foliar_fertilizer.keep_master_identity() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF (NEW.factory_id,NEW.id,NEW.kind,NEW.source_ref) IS DISTINCT FROM
    (OLD.factory_id,OLD.id,OLD.kind,OLD.source_ref)
 THEN RAISE EXCEPTION 'Master identity is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION foliar_fertilizer.keep_master_identity() FROM PUBLIC,foliar_fertilizer_app;
CREATE TRIGGER immutable_master_identity BEFORE UPDATE ON foliar_fertilizer.factory_scoped_masters
 FOR EACH ROW EXECUTE FUNCTION foliar_fertilizer.keep_master_identity();

CREATE POLICY master_admin_read ON foliar_fertilizer.factory_scoped_masters
 FOR SELECT TO foliar_fertilizer_app USING (
 factory_id::text=current_setting('ionflow.factory_id',true)
 AND EXISTS (
 SELECT FROM foliar_fertilizer.factories f
 JOIN foliar_fertilizer.companies c ON c.id=f.company_id AND c.status='ACTIVE'
 JOIN foliar_fertilizer.user_factory_access a ON a.factory_id=f.id AND a.is_active
 JOIN foliar_fertilizer.app_users u ON u.id=a.user_id AND u.is_active
 JOIN foliar_fertilizer.user_factory_roles fr ON (fr.user_id,fr.factory_id)=(a.user_id,a.factory_id)
 JOIN foliar_fertilizer.app_roles r ON r.id=fr.role_id AND r.is_active AND r.is_system AND r.code='factory_admin'
 WHERE f.id=factory_scoped_masters.factory_id AND f.status='ACTIVE'
 AND c.id::text=current_setting('ionflow.company_id',true)
 AND u.id::text=current_setting('ionflow.user_id',true)
 ));
REVOKE ALL ON foliar_fertilizer.factory_scoped_masters FROM PUBLIC,foliar_fertilizer_app;
GRANT SELECT ON foliar_fertilizer.factory_scoped_masters TO foliar_fertilizer_app;
DO $$ BEGIN
 IF EXISTS (SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
 WHERE c.oid='foliar_fertilizer.factory_scoped_masters'::regclass AND a.grantee<>c.relowner
 AND (a.grantee<>'foliar_fertilizer_app'::regrole OR a.privilege_type<>'SELECT' OR a.is_grantable))
 THEN RAISE EXCEPTION 'Unexpected master grants'; END IF;
END $$;
COMMIT;
