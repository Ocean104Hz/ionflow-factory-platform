BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 18);
LOCK TABLE foliar_fertilizer.document_number_settings, foliar_fertilizer.document_number_reservations IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE warehouse_code <> '') OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE use_warehouse_code) THEN
    RAISE EXCEPTION 'Warehouse numbering is in use; use a forward fix';
  END IF;
END $$;
ALTER TABLE foliar_fertilizer.document_number_reservations DROP COLUMN warehouse_code;
ALTER TABLE foliar_fertilizer.document_number_settings DROP COLUMN use_warehouse_code;
COMMIT;
