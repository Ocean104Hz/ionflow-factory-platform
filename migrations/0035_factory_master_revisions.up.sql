BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SELECT pg_advisory_xact_lock(hashtext('foliar_fertilizer'),hashtext('0035_factory_master_revisions'));
DO $$ BEGIN
 IF current_database()<>'production' OR current_user<>'foliar_fertilizer_owner' OR session_user<>current_user
 OR NOT EXISTS (SELECT FROM pg_namespace WHERE nspname='foliar_fertilizer' AND nspowner=current_user::regrole)
 OR NOT EXISTS (SELECT FROM pg_class WHERE oid='foliar_fertilizer.factory_scoped_masters'::regclass
 AND relowner=current_user::regrole AND relrowsecurity AND relforcerowsecurity)
 OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname='foliar_fertilizer_app' AND NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole))
 OR pg_has_role('foliar_fertilizer_app',current_user,'MEMBER')
 OR has_any_column_privilege('foliar_fertilizer_app','foliar_fertilizer.factory_scoped_masters','INSERT,UPDATE')
 OR has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.factory_scoped_masters','DELETE,TRUNCATE')
 THEN RAISE EXCEPTION 'Unexpected target or unsafe runtime'; END IF;
END $$;

-- version and updated_at continue to represent the imported source snapshot.
ALTER TABLE foliar_fertilizer.factory_scoped_masters
 ADD COLUMN revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 ADD COLUMN revised_at timestamptz;
CREATE FUNCTION foliar_fertilizer.guard_master_revision() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF (NEW.code,NEW.version,NEW.updated_at,NEW.created_at) IS DISTINCT FROM (OLD.code,OLD.version,OLD.updated_at,OLD.created_at)
 OR NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Invalid master revision' USING ERRCODE='23514'; END IF;
 NEW.revised_at=clock_timestamp();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION foliar_fertilizer.guard_master_revision() FROM PUBLIC,foliar_fertilizer_app;
CREATE TRIGGER protect_master_revision BEFORE UPDATE ON foliar_fertilizer.factory_scoped_masters
 FOR EACH ROW EXECUTE FUNCTION foliar_fertilizer.guard_master_revision();

CREATE TABLE foliar_fertilizer.factory_master_audit(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_user_id bigint NOT NULL REFERENCES foliar_fertilizer.app_users(id),
 factory_id uuid NOT NULL,
 master_id text NOT NULL,
 kind text NOT NULL,
 action text NOT NULL CHECK(action IN ('create','update','activate','deactivate')),
 before_data jsonb,
 after_data jsonb NOT NULL CHECK(jsonb_typeof(after_data)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK ((action='create')=(before_data IS NULL)),
 FOREIGN KEY(factory_id,kind,master_id) REFERENCES foliar_fertilizer.factory_scoped_masters(factory_id,kind,id)
);
CREATE INDEX factory_master_audit_history ON foliar_fertilizer.factory_master_audit(factory_id,created_at DESC);
ALTER TABLE foliar_fertilizer.factory_master_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE foliar_fertilizer.factory_master_audit FORCE ROW LEVEL SECURITY;
REVOKE ALL ON foliar_fertilizer.factory_master_audit FROM PUBLIC,foliar_fertilizer_app;
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
 WHERE c.oid='foliar_fertilizer.factory_master_audit'::regclass AND a.grantee<>c.relowner)
 THEN RAISE EXCEPTION 'Unexpected audit grants'; END IF;
END $$;
COMMIT;
