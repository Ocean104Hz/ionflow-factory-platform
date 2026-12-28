BEGIN;
INSERT INTO __FACTORY_SCHEMA__.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('material_receiving_inspection','MRI-','YY',3,false),
  ('organic_extraction_material_ledger','EXM-','YY',3,false),
  ('effervescent_material_ledger','EFM-','YY',3,false);
COMMIT;
