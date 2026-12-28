-- Document numbers (FGM + YYMM + running number) for finished goods movement reports. Run as foliar_fertilizer_owner.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 36);
-- Same lock as number allocation and report saves.
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('finished_goods_movements'));
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner'
    OR to_regclass('foliar_fertilizer.finished_goods_movement_reports') IS NULL
    OR NOT EXISTS (SELECT 1 FROM foliar_fertilizer.app_modules WHERE module_key='finished_goods_movements' AND is_active)
    OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='foliar_fertilizer' AND table_name='finished_goods_movement_reports' AND column_name='document_no')
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_settings WHERE document_type='finished_goods_movements') THEN
    RAISE EXCEPTION 'Finished goods movement numbering preflight failed; no changes made';
  END IF;
END $$;
LOCK TABLE foliar_fertilizer.finished_goods_movement_reports IN ACCESS EXCLUSIVE MODE;

INSERT INTO foliar_fertilizer.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('finished_goods_movements','FGM','YY',3,false);

ALTER TABLE foliar_fertilizer.finished_goods_movement_reports ADD COLUMN document_no text;
-- Reports saved before numbering, deleted ones included, are numbered in date order within each month.
CREATE TEMP TABLE movement_numbers ON COMMIT DROP AS
  SELECT id, to_char(report_date,'YYYYMM') AS period_key, row_number() OVER (PARTITION BY to_char(report_date,'YYYYMM') ORDER BY report_date, created_at, id)::integer AS sequence
  FROM foliar_fertilizer.finished_goods_movement_reports;
UPDATE foliar_fertilizer.finished_goods_movement_reports r
  SET document_no = 'FGM' || right(n.period_key,4) || lpad(n.sequence::text, greatest(3, length(n.sequence::text)), '0')
  FROM pg_temp.movement_numbers n WHERE n.id = r.id;
INSERT INTO foliar_fertilizer.document_number_counters(document_type,period_key,scope_key,last_seq)
  SELECT 'finished_goods_movements', period_key, '', max(sequence) FROM pg_temp.movement_numbers GROUP BY period_key;

ALTER TABLE foliar_fertilizer.finished_goods_movement_reports
  ALTER COLUMN document_no SET NOT NULL,
  ADD CONSTRAINT finished_goods_movement_reports_document_no_key UNIQUE (document_no),
  ADD CONSTRAINT finished_goods_movement_reports_document_no_check CHECK (document_no = upper(btrim(document_no)) AND document_no ~ '^[A-Z0-9/_-]{4,65}$');
COMMIT;
