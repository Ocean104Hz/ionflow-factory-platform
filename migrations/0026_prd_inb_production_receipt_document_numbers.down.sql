BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 26);
SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1);
LOCK TABLE foliar_fertilizer.warehouse_receipts IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type IN ('product_production_orders_v1','raw_material_receiving','production_receipts_v1'))
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type IN ('product_production_orders_v1','raw_material_receiving','production_receipts_v1') AND last_seq>0)
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.production_v1_documents WHERE (kind='order' AND document_no LIKE 'PRD-%') OR (kind='receipt' AND document_no LIKE 'PRV-%'))
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.warehouse_receipts WHERE document_no LIKE 'INB-%') THEN
    RAISE EXCEPTION 'Cannot roll back document-number settings with reservations, counters, or legacy documents; numbering history is preserved';
  END IF;
END $$;
DELETE FROM foliar_fertilizer.document_number_counters WHERE document_type IN ('product_production_orders_v1','raw_material_receiving','production_receipts_v1');
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('product_production_orders_v1','raw_material_receiving','production_receipts_v1');
COMMIT;
