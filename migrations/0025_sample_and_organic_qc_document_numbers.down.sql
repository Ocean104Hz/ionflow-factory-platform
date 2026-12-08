BEGIN;
SET LOCAL search_path = pg_catalog;
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) THEN
    RAISE EXCEPTION 'Unexpected rollback target';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('qc_organic_fertilizer'));
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('sample_submissions'));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type IN ('sample_submissions','qc_organic_fertilizer'))
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type IN ('sample_submissions','qc_organic_fertilizer'))
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.qc_documents WHERE kind IN ('sample_submissions','qc_organic_fertilizer'))
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('sample_submissions','qc_organic_fertilizer')
      AND (updated_by IS NOT NULL OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code
        OR (document_type='sample_submissions' AND prefix<>'SS-') OR (document_type='qc_organic_fertilizer' AND prefix<>'QC-OF-'))) THEN
    RAISE EXCEPTION 'Numbering history or customized settings exists; retain migration and data';
  END IF;
END $$;
DROP INDEX foliar_fertilizer.qc_documents_sample_number_all;
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('sample_submissions','qc_organic_fertilizer');
COMMIT;
