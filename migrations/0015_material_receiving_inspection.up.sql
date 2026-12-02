BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'foliar_fertilizer' AND pg_get_userbyid(nspowner) = current_user)
    OR to_regclass('foliar_fertilizer.qc_documents') IS NULL
    OR NOT EXISTS (SELECT 1 FROM foliar_fertilizer.app_roles WHERE code = 'factory_admin' AND is_active) THEN
    RAISE EXCEPTION 'Unexpected inspection migration target or missing QC/admin';
  END IF;
END $$;
LOCK TABLE foliar_fertilizer.app_modules IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE foliar_fertilizer.qc_documents IN ACCESS EXCLUSIVE MODE;
-- Only replace the exact original kind allowlist; fail closed on schema drift.
DO $$
DECLARE existing text;
BEGIN
  SELECT regexp_replace(pg_get_expr(conbin, conrelid), '[[:space:]()]|::text', '', 'g') INTO existing
  FROM pg_constraint WHERE conrelid = 'foliar_fertilizer.qc_documents'::regclass
    AND conname = 'qc_documents_kind_check' AND contype = 'c' AND convalidated;
  IF existing IS DISTINCT FROM $expected$kind=ANYARRAY['qc_organic_fertilizer','nc_reports','sample_submissions','sample_submission_log','lab_sample_receiving','qc_product_weight_check']$expected$ THEN
    RAISE EXCEPTION 'Existing QC kind constraint differs from migration 0009; review required';
  END IF;
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key = 'material_receiving_inspection' OR href = '/material-receiving-inspection') THEN
    RAISE EXCEPTION 'Inspection module already exists; review migration state';
  END IF;
END $$;
INSERT INTO foliar_fertilizer.app_modules(module_key,title,group_key,href,sort_order)
SELECT 'material_receiving_inspection','ใบบันทึกการตรวจรับวัสดุ','QC','/material-receiving-inspection',COALESCE(MAX(sort_order),0)+10
FROM foliar_fertilizer.app_modules;
-- Follow the existing finished-goods module migration: grant only factory_admin initially.
INSERT INTO foliar_fertilizer.app_role_modules(role_id,module_key)
SELECT id,'material_receiving_inspection' FROM foliar_fertilizer.app_roles WHERE code='factory_admin';
ALTER TABLE foliar_fertilizer.qc_documents DROP CONSTRAINT qc_documents_kind_check;
ALTER TABLE foliar_fertilizer.qc_documents ADD CONSTRAINT qc_documents_kind_check CHECK (
  kind IN ('qc_organic_fertilizer','nc_reports','sample_submissions','sample_submission_log','lab_sample_receiving','qc_product_weight_check','material_receiving_inspection')
);
COMMIT;
