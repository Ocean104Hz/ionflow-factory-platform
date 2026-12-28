-- FR-P2-07: daily finished goods receive/issue report. Run as foliar_fertilizer_owner.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';
LOCK TABLE foliar_fertilizer.app_modules IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE foliar_fertilizer.app_role_modules IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user)
    OR NOT EXISTS (SELECT 1 FROM foliar_fertilizer.app_roles WHERE code='factory_admin' AND is_active)
    OR to_regclass('foliar_fertilizer.finished_goods_movement_reports') IS NOT NULL
    OR to_regclass('foliar_fertilizer.finished_goods_movement_report_lines') IS NOT NULL
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key='finished_goods_movements' OR href='/finished-goods-movements') THEN
    RAISE EXCEPTION 'Finished goods movement preflight failed; no changes made';
  END IF;
END $$;

CREATE TABLE foliar_fertilizer.finished_goods_movement_reports (
  id uuid PRIMARY KEY,
  report_date date NOT NULL,
  product_type text NOT NULL CHECK (product_type IN ('FACTORY','ODM')),
  prepared_by text NOT NULL DEFAULT '' CHECK (length(prepared_by) <= 200),
  checked_by text NOT NULL DEFAULT '' CHECK (length(checked_by) <= 200),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_by bigint NOT NULL REFERENCES foliar_fertilizer.app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by bigint NOT NULL REFERENCES foliar_fertilizer.app_users(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz
);
-- The paper has no document number: one live report per date and product type identifies it.
CREATE UNIQUE INDEX finished_goods_movement_reports_live_key
  ON foliar_fertilizer.finished_goods_movement_reports (report_date, product_type) WHERE deleted_at IS NULL;

CREATE TABLE foliar_fertilizer.finished_goods_movement_report_lines (
  report_id uuid NOT NULL REFERENCES foliar_fertilizer.finished_goods_movement_reports(id),
  line_no integer NOT NULL CHECK (line_no > 0),
  -- Heading row above the products on the paper, e.g. IAT.
  group_name text NOT NULL DEFAULT '' CHECK (length(group_name) <= 200),
  product_code text NOT NULL DEFAULT '' CHECK (length(product_code) <= 100),
  product_name text NOT NULL CHECK (btrim(product_name) <> '' AND length(product_name) <= 500),
  unit text NOT NULL CHECK (btrim(unit) <> '' AND length(unit) <= 100),
  -- NULL is an empty cell on the paper, which is not the same as zero.
  opening_quantity numeric(14,3),
  produced_quantity numeric(14,3) CHECK (produced_quantity >= 0),
  issued_quantity numeric(14,3) CHECK (issued_quantity >= 0),
  remaining_quantity numeric(16,3) GENERATED ALWAYS AS (
    CASE WHEN opening_quantity IS NULL AND produced_quantity IS NULL AND issued_quantity IS NULL THEN NULL
      ELSE COALESCE(opening_quantity,0) + COALESCE(produced_quantity,0) - COALESCE(issued_quantity,0) END
  ) STORED,
  remark text NOT NULL DEFAULT '' CHECK (length(remark) <= 1000),
  PRIMARY KEY (report_id, line_no)
);
CREATE INDEX finished_goods_movement_report_lines_code_idx
  ON foliar_fertilizer.finished_goods_movement_report_lines (product_code) WHERE product_code <> '';

GRANT SELECT, INSERT, UPDATE ON foliar_fertilizer.finished_goods_movement_reports TO foliar_fertilizer_app;
GRANT SELECT, INSERT, DELETE ON foliar_fertilizer.finished_goods_movement_report_lines TO foliar_fertilizer_app;

INSERT INTO foliar_fertilizer.app_modules(module_key,title,group_key,href,sort_order)
SELECT 'finished_goods_movements','ใบรายงานรับ-จ่ายสินค้าสำเร็จรูป','WAREHOUSE','/finished-goods-movements',COALESCE(MAX(sort_order),0)+10
FROM foliar_fertilizer.app_modules;
-- Existing convention: factory_admin first; other roles are granted in settings.
INSERT INTO foliar_fertilizer.app_role_modules(role_id,module_key)
SELECT id,'finished_goods_movements' FROM foliar_fertilizer.app_roles WHERE code='factory_admin' AND is_active;

DO $$ BEGIN
  IF NOT has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.finished_goods_movement_reports','SELECT, INSERT, UPDATE')
    OR NOT has_table_privilege('foliar_fertilizer_app','foliar_fertilizer.finished_goods_movement_report_lines','DELETE')
    OR (SELECT count(*) FROM foliar_fertilizer.app_role_modules WHERE module_key='finished_goods_movements') <> 1 THEN
    RAISE EXCEPTION 'Finished goods movement postflight failed; transaction rolled back';
  END IF;
END $$;
COMMIT;
