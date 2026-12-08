BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 27);
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('material_requisitions'));
LOCK TABLE foliar_fertilizer.warehouse_requisitions IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.warehouse_requisitions)
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type='material_requisitions')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type='material_requisitions' AND last_seq>0) THEN
    RAISE EXCEPTION 'Cannot roll back requisition numbering after documents, reservations, or counters exist; history and duplicate protection are retained';
  END IF;
END $$;
DROP INDEX foliar_fertilizer.warehouse_requisition_number_all;
DELETE FROM foliar_fertilizer.document_number_counters WHERE document_type='material_requisitions';
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type='material_requisitions';
COMMIT;
