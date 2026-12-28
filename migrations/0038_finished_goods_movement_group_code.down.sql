-- Only reversible while no line holds a brand code.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 38);
LOCK TABLE foliar_fertilizer.finished_goods_movement_report_lines IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.finished_goods_movement_report_lines WHERE group_code <> '') THEN
    RAISE EXCEPTION 'Unexpected target, or brand codes exist; rollback refused';
  END IF;
END $$;
ALTER TABLE foliar_fertilizer.finished_goods_movement_report_lines DROP COLUMN group_code;
COMMIT;
