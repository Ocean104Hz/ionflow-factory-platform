-- Manual rollback only; refuse to remove a module with any saved or deleted documents.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner' THEN
    RAISE EXCEPTION 'Unexpected inspection rollback target';
  END IF;
END $$;
LOCK TABLE foliar_fertilizer.app_modules IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE foliar_fertilizer.qc_documents IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE existing text;
BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.qc_documents WHERE kind = 'material_receiving_inspection') THEN
    RAISE EXCEPTION 'Inspection documents exist; use a forward fix instead';
  END IF;
  SELECT regexp_replace(pg_get_expr(conbin, conrelid), '[[:space:]()]|::text', '', 'g') INTO existing
  FROM pg_constraint WHERE conrelid = 'foliar_fertilizer.qc_documents'::regclass
    AND conname = 'qc_documents_kind_check' AND contype = 'c' AND convalidated;
  IF existing IS DISTINCT FROM $expected$kind=ANYARRAY['qc_organic_fertilizer','nc_reports','sample_submissions','sample_submission_log','lab_sample_receiving','qc_product_weight_check','material_receiving_inspection']$expected$ THEN
    RAISE EXCEPTION 'Current kind constraint differs from expected; review required';
  END IF;
END $$;
ALTER TABLE foliar_fertilizer.qc_documents DROP CONSTRAINT qc_documents_kind_check;
ALTER TABLE foliar_fertilizer.qc_documents ADD CONSTRAINT qc_documents_kind_check CHECK (
  kind IN ('qc_organic_fertilizer','nc_reports','sample_submissions','sample_submission_log','lab_sample_receiving','qc_product_weight_check')
);
DELETE FROM foliar_fertilizer.app_role_modules WHERE module_key='material_receiving_inspection';
DELETE FROM foliar_fertilizer.app_modules WHERE module_key='material_receiving_inspection' AND href='/material-receiving-inspection';
COMMIT;
