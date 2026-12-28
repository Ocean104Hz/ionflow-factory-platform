-- The brand code of a group, kept next to its name as it was when the report was saved. Run as foliar_fertilizer_owner.
-- Existing lines keep an empty code: their group names were typed by hand.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 38);
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR to_regclass('foliar_fertilizer.finished_goods_movement_report_lines') IS NULL
    OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='foliar_fertilizer'
      AND table_name='finished_goods_movement_report_lines' AND column_name='group_code') THEN
    RAISE EXCEPTION 'Movement group code preflight failed; no changes made';
  END IF;
END $$;
ALTER TABLE foliar_fertilizer.finished_goods_movement_report_lines
  ADD COLUMN group_code text NOT NULL DEFAULT '' CONSTRAINT finished_goods_movement_lines_group_code_check CHECK (length(group_code) <= 100);
COMMIT;
