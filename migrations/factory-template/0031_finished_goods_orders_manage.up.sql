-- Lets the app edit and delete finished goods orders (history actions). Run as __FACTORY_OWNER__.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> '__FACTORY_OWNER__'
    OR to_regclass('__FACTORY_SCHEMA__.finished_goods_orders') IS NULL THEN
    RAISE EXCEPTION 'Unexpected target or finished_goods_orders is missing';
  END IF;
END $$;
GRANT UPDATE, DELETE ON __FACTORY_SCHEMA__.finished_goods_orders TO __FACTORY_APP__;
DO $$ BEGIN
  IF NOT has_table_privilege('__FACTORY_APP__','__FACTORY_SCHEMA__.finished_goods_orders','UPDATE')
    OR NOT has_table_privilege('__FACTORY_APP__','__FACTORY_SCHEMA__.finished_goods_orders','DELETE') THEN
    RAISE EXCEPTION 'FG manage postflight failed; transaction rolled back';
  END IF;
END $$;
COMMIT;
