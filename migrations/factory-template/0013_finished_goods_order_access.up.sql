-- Proposed access registration only. Verify target and migration history before execution.
BEGIN;
LOCK TABLE __FACTORY_SCHEMA__.app_modules IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO __FACTORY_SCHEMA__.app_modules(module_key,title,group_key,href,sort_order)
SELECT 'finished_goods_orders','ใบสั่งผลิตสินค้าสำเร็จรูป','PRODUCTION','/finished-goods-orders',COALESCE(MAX(sort_order),0)+10
FROM __FACTORY_SCHEMA__.app_modules;
INSERT INTO __FACTORY_SCHEMA__.app_role_modules(role_id,module_key)
SELECT id,'finished_goods_orders' FROM __FACTORY_SCHEMA__.app_roles WHERE code='factory_admin';
COMMIT;
