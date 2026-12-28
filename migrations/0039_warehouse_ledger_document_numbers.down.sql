-- Only reversible while no document has a number and no number was ever allocated.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 39);
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('material_receiving_inspection'));
SELECT pg_catalog.pg_advisory_xact_lock(20261126, pg_catalog.hashtext('organic_extraction_material_ledger'));
SELECT pg_catalog.pg_advisory_xact_lock(20261126, pg_catalog.hashtext('effervescent_material_ledger'));
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters
      WHERE document_type IN ('material_receiving_inspection','organic_extraction_material_ledger','effervescent_material_ledger'))
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations
      WHERE document_type IN ('material_receiving_inspection','organic_extraction_material_ledger','effervescent_material_ledger')) THEN
    RAISE EXCEPTION 'Unexpected target, or numbers already exist; rollback refused';
  END IF;
END $$;
DELETE FROM foliar_fertilizer.document_number_settings
  WHERE document_type IN ('material_receiving_inspection','organic_extraction_material_ledger','effervescent_material_ledger');
COMMIT;
