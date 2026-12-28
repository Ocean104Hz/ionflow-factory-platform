-- Only reversible while no report exists and no number was ever allocated.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 36);
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('finished_goods_movements'));
LOCK TABLE foliar_fertilizer.finished_goods_movement_reports IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.finished_goods_movement_reports)
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type='finished_goods_movements')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type='finished_goods_movements') THEN
    RAISE EXCEPTION 'Unexpected target, or reports/numbers already exist; rollback refused';
  END IF;
END $$;
ALTER TABLE foliar_fertilizer.finished_goods_movement_reports DROP COLUMN document_no;
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type='finished_goods_movements';
COMMIT;
