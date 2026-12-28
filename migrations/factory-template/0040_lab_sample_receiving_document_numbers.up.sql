BEGIN;
INSERT INTO __FACTORY_SCHEMA__.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('lab_sample_receiving','LAB-','YY',3,false);
COMMIT;
