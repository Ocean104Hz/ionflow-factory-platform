BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 17);
LOCK TABLE foliar_fertilizer.document_number_settings, foliar_fertilizer.document_number_reservations IN ACCESS EXCLUSIVE MODE;
-- Refuse rollback if it would discard a non-default format or its reservation history.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE year_format <> 'YY' OR sequence_digits <> 3)
     OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE year_format <> 'YY' OR sequence_digits <> 3) THEN
    RAISE EXCEPTION 'Cannot roll back numbering formats: non-default settings or reservations exist';
  END IF;
END $$;
ALTER TABLE foliar_fertilizer.document_number_reservations DROP COLUMN year_format, DROP COLUMN sequence_digits;
ALTER TABLE foliar_fertilizer.document_number_settings DROP COLUMN year_format, DROP COLUMN sequence_digits;
COMMIT;
