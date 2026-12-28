-- Document numbers for the material receiving inspection and the two organic raw material ledgers.
-- MRI- / EXM- / EFM- + YYMM + running number. Run as foliar_fertilizer_owner.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 39);
-- Same locks as number allocation and document saves.
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('material_receiving_inspection'));
SELECT pg_catalog.pg_advisory_xact_lock(20261126, pg_catalog.hashtext('organic_extraction_material_ledger'));
SELECT pg_catalog.pg_advisory_xact_lock(20261126, pg_catalog.hashtext('effervescent_material_ledger'));
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR to_regclass('foliar_fertilizer.qc_documents') IS NULL
    OR to_regclass('foliar_fertilizer.organic_documents') IS NULL
    OR (SELECT count(*) FROM foliar_fertilizer.app_modules WHERE is_active
      AND module_key IN ('material_receiving_inspection','organic_extraction_material_ledger','effervescent_material_ledger')) <> 3
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings
      WHERE document_type IN ('material_receiving_inspection','organic_extraction_material_ledger','effervescent_material_ledger')) THEN
    RAISE EXCEPTION 'Document numbering preflight failed; no changes made';
  END IF;
END $$;

INSERT INTO foliar_fertilizer.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('material_receiving_inspection','MRI-','YY',3,false),
  ('organic_extraction_material_ledger','EXM-','YY',3,false),
  ('effervescent_material_ledger','EFM-','YY',3,false);

-- Documents saved before numbering are numbered in date order within each month; deleted ones are left as they are.
-- The inspection keeps its PR/PO reference in doc_no, so its own number is stored in document_no.
CREATE TEMP TABLE backfill_numbers ON COMMIT DROP AS
  SELECT id, kind, period_key,
    row_number() OVER (PARTITION BY kind, period_key ORDER BY document_date, created_at, id)::integer AS sequence
  FROM (
    SELECT id, kind, payload->>'receive_date' AS document_date, payload->>'created_at' AS created_at,
      replace(left(payload->>'receive_date',7),'-','') AS period_key
    FROM foliar_fertilizer.qc_documents WHERE kind='material_receiving_inspection' AND deleted_at IS NULL
    UNION ALL
    SELECT id, kind, document_date::text, payload->>'created_at', to_char(document_date,'YYYYMM')
    FROM foliar_fertilizer.organic_documents
    WHERE kind IN ('organic_extraction_material_ledger','effervescent_material_ledger') AND deleted_at IS NULL
  ) documents;
UPDATE foliar_fertilizer.qc_documents d
  SET payload = d.payload || jsonb_build_object('document_no', 'MRI-' || right(n.period_key,4) || lpad(n.sequence::text, greatest(3, length(n.sequence::text)), '0'))
  FROM pg_temp.backfill_numbers n WHERE n.id = d.id AND n.kind = d.kind;
UPDATE foliar_fertilizer.organic_documents d
  SET payload = d.payload || jsonb_build_object('doc_no', CASE d.kind WHEN 'effervescent_material_ledger' THEN 'EFM-' ELSE 'EXM-' END
    || right(n.period_key,4) || lpad(n.sequence::text, greatest(3, length(n.sequence::text)), '0'))
  FROM pg_temp.backfill_numbers n WHERE n.id = d.id AND n.kind = d.kind;
INSERT INTO foliar_fertilizer.document_number_counters(document_type,period_key,scope_key,last_seq)
  SELECT kind, period_key, '', max(sequence) FROM pg_temp.backfill_numbers GROUP BY kind, period_key;
COMMIT;
