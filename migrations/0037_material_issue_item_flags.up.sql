-- "ชำรุด" and "เบิกเพิ่ม" of a material issue line become yes/no. Run as foliar_fertilizer_owner.
-- The old quantity columns stay, unused, because the released app still reads and writes them; drop them in a later migration.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 37);
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR to_regclass('foliar_fertilizer.r_material_issue_items') IS NULL
    OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='foliar_fertilizer' AND table_name='r_material_issue_items'
      AND column_name IN ('is_damaged','is_additional')) THEN
    RAISE EXCEPTION 'Material issue flags preflight failed; no changes made';
  END IF;
END $$;
LOCK TABLE foliar_fertilizer.r_material_issue_items IN ACCESS EXCLUSIVE MODE;
ALTER TABLE foliar_fertilizer.r_material_issue_items
  ADD COLUMN is_damaged boolean NOT NULL DEFAULT false,
  ADD COLUMN is_additional boolean NOT NULL DEFAULT false;
UPDATE foliar_fertilizer.r_material_issue_items
  SET is_damaged = COALESCE(damaged_quantity > 0, false), is_additional = COALESCE(additional_quantity > 0, false)
  WHERE damaged_quantity > 0 OR additional_quantity > 0;
-- A line is damaged or additional, never both.
ALTER TABLE foliar_fertilizer.r_material_issue_items
  ADD CONSTRAINT material_issue_items_one_flag_check CHECK (NOT (is_damaged AND is_additional));
COMMIT;
