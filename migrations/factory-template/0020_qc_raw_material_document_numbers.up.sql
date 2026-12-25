BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> '__FACTORY_OWNER__'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='__FACTORY_SCHEMA__' AND pg_get_userbyid(nspowner)=current_user)
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_modules WHERE module_key='qc_raw_material' AND is_active) THEN
    RAISE EXCEPTION 'Unexpected QC document-number target or inactive module';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('qc_raw_material'));
-- Register default settings only; do not change an existing configuration or any document.
-- QA- is the prefix used by the checked-in paper form test examples.
INSERT INTO __FACTORY_SCHEMA__.document_number_settings
  (document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('qc_raw_material','QA-','YYYY',3,true)
ON CONFLICT (document_type) DO NOTHING;
COMMIT;
