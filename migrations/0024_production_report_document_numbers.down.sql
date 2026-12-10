BEGIN;
SET LOCAL search_path = pg_catalog;
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) THEN
    RAISE EXCEPTION 'Unexpected Production Reports numbering rollback target';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type='production_reports')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type='production_reports')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type='production_reports'
      AND (updated_by IS NOT NULL OR prefix<>'RP-' OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code)) THEN
    RAISE EXCEPTION 'Production Reports numbering history/counter exists or settings were customized; retain migration and numbering data';
  END IF;
END $$;
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type='production_reports';
COMMIT;
