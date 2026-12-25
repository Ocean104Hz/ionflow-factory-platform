BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> '__FACTORY_OWNER__'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='__FACTORY_SCHEMA__' AND pg_get_userbyid(nspowner)=current_user)
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_modules WHERE module_key='material_issues' AND is_active)
    OR (SELECT count(*) FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type IN ('wip_receiving_issuing')) <> 1
    OR to_regclass('__FACTORY_SCHEMA__.m_material_issues') IS NULL THEN
    RAISE EXCEPTION 'Unexpected Material Issues numbering target, inactive module or missing migration 0022';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('material_issues'));
INSERT INTO __FACTORY_SCHEMA__.document_number_settings
  (document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('material_issues','MI-','YYYY',3,false)
ON CONFLICT (document_type) DO NOTHING;
COMMIT;
