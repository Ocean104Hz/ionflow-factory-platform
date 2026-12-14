-- Lets the app edit and delete finished goods orders (history actions). Run as foliar_fertilizer_owner.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR to_regclass('foliar_fertilizer.finished_goods_orders') IS NULL THEN
    RAISE EXCEPTION 'Unexpected target or finished_goods_orders is missing';
  END IF;
END $$;
GRANT UPDATE, DELETE ON foliar_fertilizer.finished_goods_orders TO foliar_fertilizer_app;
DO $$ BEGIN
  IF NOT has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.finished_goods_orders','UPDATE')
    OR NOT has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.finished_goods_orders','DELETE') THEN
    RAISE EXCEPTION 'FG manage postflight failed; transaction rolled back';
  END IF;
END $$;
COMMIT;
