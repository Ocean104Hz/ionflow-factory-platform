BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user)
    OR (SELECT count(*) FROM foliar_fertilizer.app_modules WHERE module_key IN ('sample_submission_log','qc_product_weight_check') AND is_active) <> 2
    OR NOT EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type='qc_raw_material') THEN
    RAISE EXCEPTION 'Unexpected QC numbering target, inactive modules or missing migration 0020';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('qc_product_weight_check'));
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('sample_submission_log'));
INSERT INTO foliar_fertilizer.document_number_settings
  (document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('sample_submission_log','SA-','YYYY',3,true), ('qc_product_weight_check','QC-W-','YYYY',3,true)
ON CONFLICT (document_type) DO NOTHING;
COMMIT;
