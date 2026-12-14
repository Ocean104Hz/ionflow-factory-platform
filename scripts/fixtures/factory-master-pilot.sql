-- Only after factory-isolation.sql on a fresh, verified local cluster.
BEGIN;
SET LOCAL search_path=pg_catalog,foliar_fertilizer;
DO $$ BEGIN
 IF current_database()<>'production' OR current_user<>'foliar_fertilizer_owner'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_server_port()<>59637
 OR current_setting('data_directory') !~ 'registry-test-[0-9a-f-]{36}$'
 OR current_setting('cluster_name') !~ '^preview-[0-9a-f]{32}$'
 THEN RAISE EXCEPTION 'Disposable cluster required'; END IF;
END $$;

INSERT INTO factories(company_id,code,name,status) SELECT id,'C','Empty pilot','ACTIVE' FROM companies WHERE code='A';
INSERT INTO user_factory_access(user_id,factory_id,is_active)
 SELECT u.id,f.id,true FROM app_users u CROSS JOIN factories f WHERE u.firebase_uid='alice' AND f.code='C';
INSERT INTO user_factory_roles(user_id,factory_id,role_id)
 SELECT u.id,f.id,r.id FROM app_users u CROSS JOIN factories f CROSS JOIN app_roles r
 WHERE u.firebase_uid='alice' AND f.code='C' AND r.code='fixture_reader';

-- Synthetic permission solely for testing the policy chain. No legacy key is a warehouse grant.
INSERT INTO app_modules(module_key,title,group_key,href,sort_order)
 VALUES ('fixture_master_read','Fixture read','TEST','/fixture-master-read',9000);
INSERT INTO app_role_modules SELECT id,'fixture_master_read' FROM app_roles WHERE code='fixture_reader';
INSERT INTO factory_modules(factory_id,module_key,is_enabled) SELECT id,'fixture_master_read',true FROM factories;
GRANT SELECT ON factory_modules TO foliar_fertilizer_app;

CREATE TABLE foliar_fertilizer.factory_scoped_masters(
 factory_id uuid NOT NULL REFERENCES factories(id),
 id text NOT NULL CHECK(id ~ '^[a-zA-Z0-9_-]{1,100}$'),
 kind text NOT NULL CHECK(kind IN ('sites','warehouses')),
 code text NOT NULL CHECK(code ~ '^[a-zA-Z0-9_-]{1,30}$'),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 name text GENERATED ALWAYS AS (payload->>'name') STORED NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),
 active boolean GENERATED ALWAYS AS ((payload->>'active')::boolean) STORED NOT NULL,
 parent_id text GENERATED ALWAYS AS (nullif(payload->>'parentId','')) STORED,
 parent_kind text GENERATED ALWAYS AS ('sites'::text) STORED,
 source_ref text NOT NULL UNIQUE CHECK(btrim(source_ref)<>''),
 version bigint NOT NULL CHECK(version>0),
 updated_at timestamptz NOT NULL,
 PRIMARY KEY(factory_id,id),
 UNIQUE(factory_id,kind,id),
 CHECK ((payload @> jsonb_build_object('id',id,'kind',kind,'code',code,'typeId','')
 AND jsonb_typeof(payload->'parentId')='string' AND jsonb_typeof(payload->'active')='boolean'
 AND jsonb_typeof(payload->'name')='string') IS TRUE),
 CHECK(kind='warehouses' OR parent_id IS NULL),
 FOREIGN KEY(factory_id,parent_kind,parent_id) REFERENCES factory_scoped_masters(factory_id,kind,id)
);
CREATE UNIQUE INDEX pilot_code ON factory_scoped_masters(factory_id,kind,upper(code));
ALTER TABLE factory_scoped_masters ENABLE ROW LEVEL SECURITY;
ALTER TABLE factory_scoped_masters FORCE ROW LEVEL SECURITY;
CREATE POLICY pilot_read ON factory_scoped_masters FOR SELECT TO foliar_fertilizer_app USING (
 fixture_visible(factory_id) AND EXISTS (
 SELECT 1 FROM foliar_fertilizer.user_factory_roles fr
 JOIN foliar_fertilizer.app_roles r ON r.id=fr.role_id AND r.is_active
 JOIN foliar_fertilizer.app_role_modules rm ON rm.role_id=r.id
 JOIN foliar_fertilizer.app_modules m ON m.module_key=rm.module_key AND m.is_active
 JOIN foliar_fertilizer.factory_modules fm ON fm.factory_id=fr.factory_id AND fm.module_key=m.module_key AND fm.is_enabled
 WHERE fr.factory_id=factory_scoped_masters.factory_id AND fr.user_id::text=current_setting('ionflow.user_id',true)
 AND r.code='fixture_reader' AND m.module_key='fixture_master_read'
 ));
REVOKE ALL ON factory_scoped_masters FROM PUBLIC,foliar_fertilizer_app;
GRANT SELECT ON factory_scoped_masters TO foliar_fertilizer_app;
COMMIT;
