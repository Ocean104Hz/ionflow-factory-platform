BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) THEN
    RAISE EXCEPTION 'Unexpected WIP numbering rollback target';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261126, pg_catalog.hashtext('wip_receiving_issuing'));
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type='wip_receiving_issuing')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type='wip_receiving_issuing')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.organic_documents WHERE kind='wip_receiving_issuing' AND btrim(coalesce(payload->>'doc_no','')) <> '')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type='wip_receiving_issuing'
      AND (updated_by IS NOT NULL OR prefix <> 'WIP-' OR year_format <> 'YYYY' OR sequence_digits <> 3 OR use_warehouse_code)) THEN
    RAISE EXCEPTION 'WIP numbering has been used or customized; do not remove settings';
  END IF;
END $$;
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type='wip_receiving_issuing';
COMMIT;
