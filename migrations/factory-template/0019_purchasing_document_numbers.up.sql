BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1);
-- Register only settings. No existing document numbers or settings are rewritten.
INSERT INTO __FACTORY_SCHEMA__.document_number_settings
  (document_type, prefix, year_format, sequence_digits, use_warehouse_code)
VALUES ('pr', 'PR-', 'YYYY', 4, false), ('purchase_orders', 'PO-', 'YY', 3, false)
ON CONFLICT (document_type) DO NOTHING;
COMMIT;
