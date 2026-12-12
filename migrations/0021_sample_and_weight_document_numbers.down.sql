BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) THEN
    RAISE EXCEPTION 'Unexpected QC numbering rollback target';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('qc_product_weight_check'));
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('sample_submission_log'));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type IN ('sample_submission_log','qc_product_weight_check'))
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type IN ('sample_submission_log','qc_product_weight_check'))
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('sample_submission_log','qc_product_weight_check')
      AND (updated_by IS NOT NULL OR prefix <> CASE document_type WHEN 'sample_submission_log' THEN 'SA-' ELSE 'QC-W-' END OR year_format <> 'YYYY' OR sequence_digits <> 3 OR NOT use_warehouse_code)) THEN
    RAISE EXCEPTION 'Numbering has been used or customized; do not remove settings';
  END IF;
END $$;
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('sample_submission_log','qc_product_weight_check');
COMMIT;
