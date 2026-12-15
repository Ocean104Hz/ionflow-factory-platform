-- Only loaded in a new, directory-verified local cluster.
BEGIN;
SET LOCAL search_path=foliar_fertilizer,pg_catalog;
DO $$ BEGIN
 IF current_database()<>'factory_preview' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR inet_server_port()<>59637 OR current_setting('data_directory') !~ 'registry-test-[0-9a-f-]{36}$'
 OR current_setting('cluster_name') !~ '^preview-[0-9a-f]{32}$' OR current_user<>'foliar_fertilizer_owner'
 OR (SELECT nspowner FROM pg_namespace WHERE nspname='foliar_fertilizer')<>current_user::regrole
 OR EXISTS(SELECT FROM factory_scoped_masters) OR EXISTS(SELECT FROM settings_masters)
 THEN RAISE EXCEPTION 'Empty disposable target required'; END IF;
END $$;
CREATE TABLE rehearsal_state(singleton boolean PRIMARY KEY CHECK(singleton),phase text NOT NULL CHECK(phase IN ('legacy','scoped')));
INSERT INTO rehearsal_state VALUES(true,'legacy');
GRANT SELECT ON rehearsal_state TO foliar_fertilizer_app,preview_master,preview_reference;
CREATE POLICY rehearsal_reader ON factory_scoped_masters AS RESTRICTIVE FOR SELECT
 TO foliar_fertilizer_app,preview_master,preview_reference
 USING ((SELECT phase FROM rehearsal_state WHERE singleton)='scoped');
CREATE TABLE rehearsal_entitlements(user_id bigint REFERENCES app_users(id),operation text,approved boolean NOT NULL DEFAULT false,PRIMARY KEY(user_id,operation));
INSERT INTO rehearsal_entitlements SELECT id,'masters.read',true FROM app_users WHERE firebase_uid='bob';
INSERT INTO rehearsal_entitlements SELECT id,'access.write',true FROM app_users WHERE firebase_uid='eve';
CREATE VIEW protected_users AS SELECT user_id id FROM platform_admins UNION SELECT user_id FROM user_factory_access UNION SELECT user_id FROM rehearsal_entitlements;
GRANT USAGE ON SCHEMA foliar_fertilizer TO preview_legacy;
GRANT SELECT ON rehearsal_state,rehearsal_entitlements,protected_users,settings_masters,factory_branding,app_roles,app_user_roles,user_factory_roles TO preview_legacy;
GRANT SELECT(id,email,firebase_uid,is_active) ON app_users TO preview_legacy;
INSERT INTO user_factory_roles(user_id,factory_id,role_id)
SELECT u.id,f.id,r.id FROM app_users u CROSS JOIN factories f CROSS JOIN app_roles r WHERE u.firebase_uid='alice' AND f.code='A' AND r.code='factory_admin';
INSERT INTO factory_modules(factory_id,module_key,is_enabled) SELECT id,'purchase_orders',true FROM factories WHERE code='A';

-- Serialized with final validation. A stale repeatable-read snapshot must fail on the row lock.
CREATE FUNCTION rehearsal_fence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE current_phase text;
BEGIN
 IF TG_TABLE_NAME='settings_masters' THEN
   IF (TG_OP='INSERT' OR (OLD.kind NOT IN ('sites','warehouses') AND OLD.payload->>'kind' NOT IN ('sites','warehouses')))
     AND (TG_OP='DELETE' OR (NEW.kind NOT IN ('sites','warehouses') AND NEW.payload->>'kind' NOT IN ('sites','warehouses')))
   THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END; END IF;
 END IF;
 SELECT phase INTO STRICT current_phase FROM foliar_fertilizer.rehearsal_state WHERE singleton FOR SHARE;
 IF (TG_TABLE_NAME='settings_masters' AND current_phase<>'legacy') OR
 (TG_TABLE_NAME='factory_scoped_masters' AND current_phase<>'scoped' AND NOT
 (session_user='foliar_fertilizer_owner' AND current_setting('rehearsal.import',true) IS NOT DISTINCT FROM 'on' AND TG_OP='INSERT'))
 THEN RAISE EXCEPTION 'Writer fenced' USING ERRCODE='42501'; END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION rehearsal_fence() FROM PUBLIC;
CREATE TRIGGER fence_source BEFORE INSERT OR UPDATE OR DELETE ON settings_masters FOR EACH ROW EXECUTE FUNCTION rehearsal_fence();
CREATE TRIGGER fence_target BEFORE INSERT OR UPDATE OR DELETE ON factory_scoped_masters FOR EACH ROW EXECUTE FUNCTION rehearsal_fence();
COMMIT;
