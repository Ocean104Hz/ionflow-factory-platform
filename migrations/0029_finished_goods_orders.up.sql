BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 29);
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user)
    OR NOT EXISTS (SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key='finished_goods_orders' AND is_active)
    OR (SELECT count(*) FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('product_production_orders_v1','raw_material_receiving','production_receipts_v1','material_requisitions','fertilizer_powder_mixing','production_quality','packaging_report','packing_summary')) <> 8
    OR to_regclass('foliar_fertilizer.finished_goods_orders') IS NOT NULL
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type='finished_goods_orders') THEN
    RAISE EXCEPTION 'Unexpected target, missing prerequisites, or FG already initialized';
  END IF;
END $$;
CREATE TABLE foliar_fertilizer.finished_goods_orders (
  id uuid PRIMARY KEY,
  document_no text NOT NULL UNIQUE CHECK (document_no = upper(btrim(document_no)) AND document_no ~ '^[A-Z0-9/_-]{4,65}$'),
  document_date date NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  actor_id bigint NOT NULL REFERENCES foliar_fertilizer.app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX finished_goods_orders_history_idx ON foliar_fertilizer.finished_goods_orders (document_date DESC, document_no DESC);
INSERT INTO foliar_fertilizer.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('finished_goods_orders','FG-','YY',3,false);
GRANT SELECT, INSERT ON foliar_fertilizer.finished_goods_orders TO foliar_fertilizer_app;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type='finished_goods_orders' AND prefix='FG-' AND year_format='YY' AND sequence_digits=3 AND NOT use_warehouse_code)
    OR NOT has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.finished_goods_orders','SELECT')
    OR NOT has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.finished_goods_orders','INSERT') THEN
    RAISE EXCEPTION 'FG postflight failed; transaction rolled back';
  END IF;
END $$;
COMMIT;
