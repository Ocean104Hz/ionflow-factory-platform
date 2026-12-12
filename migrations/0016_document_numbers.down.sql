BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 16);
-- Never erase an issued number or an outstanding reservation during rollback.
LOCK TABLE foliar_fertilizer.document_number_reservations IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations) THEN
    RAISE EXCEPTION 'Document number reservations exist; retain tables and use a forward fix';
  END IF;
END $$;
DROP TABLE foliar_fertilizer.document_number_reservations;
DROP TABLE foliar_fertilizer.document_number_counters;
DROP TABLE foliar_fertilizer.document_number_settings;
COMMIT;
