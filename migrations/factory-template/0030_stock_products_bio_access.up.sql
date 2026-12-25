BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';
LOCK TABLE __FACTORY_SCHEMA__.app_modules IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE __FACTORY_SCHEMA__.app_role_modules IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> '__FACTORY_OWNER__'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='__FACTORY_SCHEMA__' AND pg_get_userbyid(nspowner)=current_user)
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_modules WHERE module_key='stock_products' AND group_key='WAREHOUSE' AND is_active)
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_roles WHERE code='factory_admin' AND is_active)
    OR to_regclass('__FACTORY_SCHEMA__.finished_goods_orders') IS NULL
    OR EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_modules WHERE module_key='stock_products_bio' OR href='/stock_products_bio') THEN
    RAISE EXCEPTION 'BIO access preflight failed; no changes made';
  END IF;
END $$;
INSERT INTO __FACTORY_SCHEMA__.app_modules(module_key,title,group_key,href,sort_order)
SELECT 'stock_products_bio','สต็อกสินค้า BIO','WAREHOUSE','/stock_products_bio',COALESCE(MAX(sort_order),0)+10
FROM __FACTORY_SCHEMA__.app_modules;
-- Follow the existing access migration convention: initial grant to factory_admin only.
INSERT INTO __FACTORY_SCHEMA__.app_role_modules(role_id,module_key)
SELECT id,'stock_products_bio' FROM __FACTORY_SCHEMA__.app_roles WHERE code='factory_admin' AND is_active;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_modules WHERE module_key='stock_products_bio' AND href='/stock_products_bio' AND group_key='WAREHOUSE' AND is_active)
    OR (SELECT count(*) FROM __FACTORY_SCHEMA__.app_role_modules WHERE module_key='stock_products_bio') <> 1
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_role_modules rm JOIN __FACTORY_SCHEMA__.app_roles r ON r.id=rm.role_id WHERE rm.module_key='stock_products_bio' AND r.code='factory_admin') THEN
    RAISE EXCEPTION 'BIO access postflight failed; transaction rolled back';
  END IF;
END $$;
COMMIT;
