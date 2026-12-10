-- Only reversible while FG has never allocated a number or saved a document.
BEGIN;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='5s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203,29);
SELECT pg_catalog.pg_advisory_xact_lock(20261125,pg_catalog.hashtext('finished_goods_orders'));
DO $$ BEGIN
  IF current_database()<>'production' OR current_user<>'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) THEN
    RAISE EXCEPTION 'Unexpected target';
  END IF;
END $$;
LOCK TABLE foliar_fertilizer.finished_goods_orders IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.finished_goods_orders)
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type='finished_goods_orders')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type='finished_goods_orders') THEN
    RAISE EXCEPTION 'FG has numbering history or documents; rollback refused';
  END IF;
END $$;
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type='finished_goods_orders';
DROP TABLE foliar_fertilizer.finished_goods_orders;
COMMIT;
