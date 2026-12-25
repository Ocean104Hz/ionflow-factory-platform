BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> '__FACTORY_OWNER__'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='__FACTORY_SCHEMA__' AND pg_get_userbyid(nspowner)=current_user)
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_modules WHERE module_key='product_production_orders_v1' AND is_active)
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_modules WHERE module_key='raw_material_receiving' AND is_active)
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_modules WHERE module_key='production_receipts_v1' AND is_active)
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='production_reports')
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='sample_submissions' AND prefix='SS-')
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='qc_organic_fertilizer' AND prefix='QC-OF-') THEN
    RAISE EXCEPTION 'Unexpected target or pending document-number prerequisite; no changes made';
  END IF;
  IF EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='product_production_orders_v1' AND (prefix<>'PRD-' OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code))
    OR EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='raw_material_receiving' AND (prefix<>'INB-' OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code))
    OR EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='production_receipts_v1' AND (prefix<>'PRV-' OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code)) THEN
    RAISE EXCEPTION 'Existing numbering settings do not match legacy document formats';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 26);
SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1);
LOCK TABLE __FACTORY_SCHEMA__.warehouse_receipts IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO __FACTORY_SCHEMA__.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('product_production_orders_v1','PRD-','YY',3,false),
       ('raw_material_receiving','INB-','YY',3,false),
       ('production_receipts_v1','PRV-','YY',3,false)
ON CONFLICT(document_type) DO NOTHING;
WITH legacy AS (
  SELECT 'product_production_orders_v1'::text AS document_type,'20'||substring(document_no from 5 for 2)||substring(document_no from 7 for 2) AS period_key,
    max(substring(document_no from 9)::integer)::integer AS last_seq
  FROM __FACTORY_SCHEMA__.production_v1_documents WHERE kind='order' AND document_no ~ '^PRD-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,}$'
  GROUP BY 2
  UNION ALL
  SELECT 'product_production_orders_v1','20'||yy||mm,greatest(max(last_seq),coalesce((SELECT max(r.seq) FROM __FACTORY_SCHEMA__.production_order_doc_no_reservations r WHERE r.yy=c.yy AND r.mm=c.mm),0))
  FROM __FACTORY_SCHEMA__.production_order_doc_no_counters c GROUP BY yy,mm
  UNION ALL
  SELECT 'raw_material_receiving',replace(period,'-',''),max(sequence)::integer
  FROM __FACTORY_SCHEMA__.warehouse_receipts GROUP BY period
  UNION ALL
  SELECT 'production_receipts_v1','20'||substring(document_no from 5 for 2)||substring(document_no from 7 for 2),max(substring(document_no from 9)::integer)::integer
  FROM __FACTORY_SCHEMA__.production_v1_documents WHERE kind='receipt' AND document_no ~ '^PRV-[0-9]{4}[0-9]{3,}$'
  GROUP BY 2
)
INSERT INTO __FACTORY_SCHEMA__.document_number_counters(document_type,period_key,scope_key,last_seq)
SELECT document_type,period_key,'',max(last_seq) FROM legacy GROUP BY document_type,period_key
ON CONFLICT(document_type,period_key,scope_key) DO UPDATE
SET last_seq=greatest(document_number_counters.last_seq,EXCLUDED.last_seq);
COMMIT;
