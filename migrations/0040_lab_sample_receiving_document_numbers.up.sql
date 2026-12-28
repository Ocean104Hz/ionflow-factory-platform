-- Document numbers for the i-Lab sample receiving sheets: LAB- + YYMM + running number.
-- Run as foliar_fertilizer_owner.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 40);
-- Same lock as number allocation and document saves.
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('lab_sample_receiving'));
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR to_regclass('foliar_fertilizer.qc_documents') IS NULL
    OR (SELECT count(*) FROM foliar_fertilizer.app_modules WHERE is_active AND module_key = 'lab_sample_receiving') <> 1
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type = 'lab_sample_receiving') THEN
    RAISE EXCEPTION 'Document numbering preflight failed; no changes made';
  END IF;
END $$;

INSERT INTO foliar_fertilizer.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('lab_sample_receiving','LAB-','YY',3,false);

-- Sheets saved before numbering take the Bangkok day they were first saved as their document date.
-- They are numbered in saved order within each month; deleted ones are left as they are.
CREATE TEMP TABLE backfill_numbers ON COMMIT DROP AS
  SELECT id, saved_at::date AS document_date, to_char(saved_at,'YYYYMM') AS period_key,
    row_number() OVER (PARTITION BY to_char(saved_at,'YYYYMM') ORDER BY saved_at, id)::integer AS sequence
  FROM (
    SELECT id, (payload->>'created_at')::timestamptz AT TIME ZONE 'Asia/Bangkok' AS saved_at
    FROM foliar_fertilizer.qc_documents WHERE kind='lab_sample_receiving' AND deleted_at IS NULL
  ) documents;
UPDATE foliar_fertilizer.qc_documents d
  SET payload = d.payload || jsonb_build_object('doc_date', to_char(n.document_date,'YYYY-MM-DD'),
    'doc_no', 'LAB-' || right(n.period_key,4) || lpad(n.sequence::text, greatest(3, length(n.sequence::text)), '0'))
  FROM pg_temp.backfill_numbers n WHERE n.id = d.id AND d.kind='lab_sample_receiving';
INSERT INTO foliar_fertilizer.document_number_counters(document_type,period_key,scope_key,last_seq)
  SELECT 'lab_sample_receiving', period_key, '', max(sequence) FROM pg_temp.backfill_numbers GROUP BY period_key;
COMMIT;
