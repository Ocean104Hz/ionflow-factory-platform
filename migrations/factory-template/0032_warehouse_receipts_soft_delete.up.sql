BEGIN;
ALTER TABLE __FACTORY_SCHEMA__.warehouse_receipts ADD COLUMN deleted_at timestamptz;
CREATE INDEX warehouse_receipts_active_history ON __FACTORY_SCHEMA__.warehouse_receipts (updated_at DESC, document_no) WHERE payload IS NOT NULL AND deleted_at IS NULL;
COMMIT;
