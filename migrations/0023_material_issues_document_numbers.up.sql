BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user)
    OR NOT EXISTS (SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key='material_issues' AND is_active)
    OR (SELECT count(*) FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('wip_receiving_issuing')) <> 1
    OR to_regclass('foliar_fertilizer.m_material_issues') IS NULL THEN
    RAISE EXCEPTION 'Unexpected Material Issues numbering target, inactive module or missing migration 0022';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('material_issues'));
INSERT INTO foliar_fertilizer.document_number_settings
  (document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('material_issues','MI-','YYYY',3,false)
ON CONFLICT (document_type) DO NOTHING;
COMMIT;
