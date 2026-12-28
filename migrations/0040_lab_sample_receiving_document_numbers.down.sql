-- Only reversible while no document has a number and no number was ever allocated.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 40);
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('lab_sample_receiving'));
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type = 'lab_sample_receiving')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type = 'lab_sample_receiving') THEN
    RAISE EXCEPTION 'Unexpected target, or numbers already exist; rollback refused';
  END IF;
END $$;
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type = 'lab_sample_receiving';
COMMIT;
