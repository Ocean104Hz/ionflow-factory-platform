BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) THEN
    RAISE EXCEPTION 'Unexpected Material Issues numbering rollback target';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('material_issues'));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type='material_issues')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type='material_issues')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.m_material_issues WHERE document_number !~ '^[0-9]+$')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type='material_issues'
      AND (updated_by IS NOT NULL OR prefix <> 'MI-' OR year_format <> 'YYYY' OR sequence_digits <> 3 OR use_warehouse_code)) THEN
    RAISE EXCEPTION 'Material Issues numbering has been used or customized; do not remove settings';
  END IF;
END $$;
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type='material_issues';
COMMIT;
