BEGIN;
SET LOCAL search_path = pg_catalog;
REVOKE UPDATE, DELETE ON foliar_fertilizer.finished_goods_orders FROM foliar_fertilizer_app;
COMMIT;
