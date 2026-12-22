BEGIN;
DROP INDEX IF EXISTS foliar_fertilizer.warehouse_receipts_active_history;
ALTER TABLE foliar_fertilizer.warehouse_receipts DROP COLUMN deleted_at;
COMMIT;
