-- Disposable cluster only. The integration harness verifies the data directory first.
BEGIN;
DO $$
BEGIN
  IF inet_server_port() <> 59637 OR current_setting('data_directory') !~ 'registry-test-[0-9a-f-]{36}$'
     OR NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) THEN
    RAISE EXCEPTION 'Disposable PostgreSQL fixture required';
  END IF;
END $$;
SET LOCAL search_path = foliar_fertilizer, pg_catalog;
INSERT INTO companies(code,name,status) VALUES ('A','Test A','ACTIVE'),('B','Test B','ACTIVE');
INSERT INTO factories(company_id,code,name,status) SELECT id,code,name,'ACTIVE' FROM companies;
INSERT INTO app_users(firebase_uid,email,display_name)
  SELECT code,code||'@example.test',code FROM unnest(ARRAY['alice','bob','eve','reader']) AS code;
INSERT INTO app_user_roles(user_id,role_id)
  SELECT u.id,r.id FROM app_users u CROSS JOIN app_roles r WHERE r.code='factory_user';
INSERT INTO app_roles(code,name) VALUES ('fixture_editor','Editor'),('fixture_reader','Reader');
INSERT INTO app_role_modules(role_id,module_key)
  SELECT id,'pr' FROM app_roles WHERE code IN ('fixture_editor','fixture_reader');
INSERT INTO user_factory_access(user_id,factory_id,is_active)
  SELECT u.id,f.id,true FROM app_users u JOIN factories f
    ON (u.firebase_uid IN ('alice','reader') AND f.code='A') OR (u.firebase_uid='bob' AND f.code='B');
INSERT INTO user_factory_roles(user_id,factory_id,role_id)
  SELECT a.user_id,a.factory_id,r.id FROM user_factory_access a CROSS JOIN app_roles r
    JOIN app_users u ON true
    WHERE u.id=a.user_id AND (r.code='fixture_reader' OR (u.firebase_uid<>'reader' AND r.code='fixture_editor'));

CREATE TABLE isolation_header (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  factory_id uuid NOT NULL REFERENCES factories(id),
  document_no text NOT NULL,
  UNIQUE(factory_id,id),
  UNIQUE(factory_id,document_no)
);
CREATE TABLE isolation_detail (
  factory_id uuid NOT NULL,
  header_id uuid NOT NULL,
  line integer NOT NULL,
  PRIMARY KEY(factory_id,header_id,line),
  FOREIGN KEY(factory_id,header_id) REFERENCES isolation_header(factory_id,id)
);
INSERT INTO isolation_header(factory_id,document_no) SELECT id,'SAME' FROM factories;
INSERT INTO isolation_detail SELECT factory_id,id,1 FROM isolation_header;

-- Compare canonical text, so absent, empty and malformed values never match.
-- INVOKER rights only. This is not a substitute for verified session identity.
CREATE FUNCTION fixture_visible(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT target::text = nullif(current_setting('ionflow.factory_id',true),'')
    AND EXISTS (
      SELECT FROM foliar_fertilizer.factories f
      JOIN foliar_fertilizer.companies c ON c.id=f.company_id AND c.status='ACTIVE'
      JOIN foliar_fertilizer.user_factory_access a ON a.factory_id=f.id AND a.is_active
      JOIN foliar_fertilizer.app_users u ON u.id=a.user_id AND u.is_active
      WHERE f.id=target AND f.status='ACTIVE'
        AND c.id::text=nullif(current_setting('ionflow.company_id',true),'')
        AND u.id::text=nullif(current_setting('ionflow.user_id',true),'')
    )
$$;
ALTER TABLE isolation_header ENABLE ROW LEVEL SECURITY;
ALTER TABLE isolation_header FORCE ROW LEVEL SECURITY;
ALTER TABLE isolation_detail ENABLE ROW LEVEL SECURITY;
ALTER TABLE isolation_detail FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped_header ON isolation_header FOR ALL TO foliar_fertilizer_app
  USING (fixture_visible(factory_id)) WITH CHECK (fixture_visible(factory_id));
CREATE POLICY scoped_detail ON isolation_detail FOR ALL TO foliar_fertilizer_app
  USING (fixture_visible(factory_id)) WITH CHECK (fixture_visible(factory_id));
GRANT SELECT,INSERT,UPDATE,DELETE ON isolation_header,isolation_detail TO foliar_fertilizer_app;
COMMIT;
