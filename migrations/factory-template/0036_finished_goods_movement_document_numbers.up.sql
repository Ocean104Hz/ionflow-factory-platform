BEGIN;
INSERT INTO __FACTORY_SCHEMA__.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('finished_goods_movements','FGM','YY',3,false);

ALTER TABLE __FACTORY_SCHEMA__.finished_goods_movement_reports ADD COLUMN document_no text;
ALTER TABLE __FACTORY_SCHEMA__.finished_goods_movement_reports
  ALTER COLUMN document_no SET NOT NULL,
  ADD CONSTRAINT finished_goods_movement_reports_document_no_key UNIQUE (document_no),
  ADD CONSTRAINT finished_goods_movement_reports_document_no_check CHECK (document_no = upper(btrim(document_no)) AND document_no ~ '^[A-Z0-9/_-]{4,65}$');
COMMIT;
