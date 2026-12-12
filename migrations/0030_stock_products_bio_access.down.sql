-- Explicit rollback only; do not remove access once BIO is used or additional roles are granted.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
LOCK TABLE foliar_fertilizer.app_modules IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE foliar_fertilizer.app_role_modules IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE foliar_fertilizer.m_stock_documents IN SHARE MODE;
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user)
    OR NOT EXISTS (SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key='stock_products_bio' AND href='/stock_products_bio' AND group_key='WAREHOUSE')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.m_stock_documents WHERE left(source_group_code,length('stock_products_bio:'))='stock_products_bio:')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.app_role_modules rm JOIN foliar_fertilizer.app_roles r ON r.id=rm.role_id WHERE rm.module_key='stock_products_bio' AND r.code<>'factory_admin') THEN
    RAISE EXCEPTION 'BIO rollback blocked; check current access and data';
  END IF;
END $$;
DELETE FROM foliar_fertilizer.app_role_modules WHERE module_key='stock_products_bio'
  AND role_id IN (SELECT id FROM foliar_fertilizer.app_roles WHERE code='factory_admin');
DELETE FROM foliar_fertilizer.app_modules WHERE module_key='stock_products_bio' AND href='/stock_products_bio' AND group_key='WAREHOUSE';
COMMIT;
