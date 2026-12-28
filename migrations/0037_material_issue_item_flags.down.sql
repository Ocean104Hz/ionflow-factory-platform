-- Only reversible while no line is marked.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 37);
LOCK TABLE foliar_fertilizer.r_material_issue_items IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.r_material_issue_items WHERE is_damaged OR is_additional) THEN
    RAISE EXCEPTION 'Unexpected target, or marked lines exist; rollback refused';
  END IF;
END $$;
ALTER TABLE foliar_fertilizer.r_material_issue_items DROP COLUMN is_damaged, DROP COLUMN is_additional;
COMMIT;
