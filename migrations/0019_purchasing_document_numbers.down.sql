BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1);
-- Never remove settings for a type whose numbering has been used or customized.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type IN ('pr','purchase_orders'))
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type IN ('pr','purchase_orders'))
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('pr','purchase_orders')
      AND (updated_by IS NOT NULL OR use_warehouse_code OR
        (document_type='pr' AND (prefix<>'PR-' OR year_format<>'YYYY' OR sequence_digits<>4)) OR
        (document_type='purchase_orders' AND (prefix<>'PO-' OR year_format<>'YY' OR sequence_digits<>3)))) THEN
    RAISE EXCEPTION 'Purchasing numbering has been used or customized; do not remove settings';
  END IF;
END $$;
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('pr','purchase_orders');
COMMIT;
