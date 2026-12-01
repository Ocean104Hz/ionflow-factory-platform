BEGIN;

DELETE FROM foliar_fertilizer.app_role_modules
WHERE module_key = 'finished_goods_orders';

DELETE FROM foliar_fertilizer.app_modules
WHERE module_key = 'finished_goods_orders'
  AND href = '/finished-goods-orders';

COMMIT;