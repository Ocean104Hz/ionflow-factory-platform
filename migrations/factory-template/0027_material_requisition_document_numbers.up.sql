BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> '__FACTORY_OWNER__'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='__FACTORY_SCHEMA__' AND pg_get_userbyid(nspowner)=current_user)
    OR to_regclass('__FACTORY_SCHEMA__.warehouse_requisitions') IS NULL
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_modules WHERE module_key='material_requisitions' AND is_active)
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='production_reports')
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='sample_submissions' AND prefix='SS-')
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='qc_organic_fertilizer' AND prefix='QC-OF-') THEN
    RAISE EXCEPTION 'Unexpected target or Migration 0024/0025 prerequisite settings missing; no changes made';
  END IF;
  IF EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='material_requisitions'
      AND (prefix<>'ST-' OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code)) THEN
    RAISE EXCEPTION 'Existing material requisition numbering settings conflict with this migration';
  END IF;
  IF EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.warehouse_requisitions
      WHERE document_no ~* '^ST-[0-9]{2}(0[1-9]|1[0-2])[0-9]{10,}$'
        AND substring(document_no from 8)::numeric > 999999999) THEN
    RAISE EXCEPTION 'Existing requisition sequence exceeds the shared counter range; preserve and review before migration';
  END IF;
  IF EXISTS (SELECT lower(btrim(document_no)) FROM __FACTORY_SCHEMA__.warehouse_requisitions GROUP BY lower(btrim(document_no)) HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Duplicate historical requisition numbers found; resolve by review without rewriting documents';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 27);
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('material_requisitions'));
LOCK TABLE __FACTORY_SCHEMA__.warehouse_requisitions IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT lower(btrim(document_no)) FROM __FACTORY_SCHEMA__.warehouse_requisitions GROUP BY lower(btrim(document_no)) HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Duplicate historical requisition numbers found after lock; no changes made';
  END IF;
END $$;
INSERT INTO __FACTORY_SCHEMA__.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('material_requisitions','ST-','YY',3,false)
ON CONFLICT(document_type) DO NOTHING;
INSERT INTO __FACTORY_SCHEMA__.document_number_counters(document_type,period_key,scope_key,last_seq)
SELECT 'material_requisitions','20'||substring(document_no from 4 for 4),'',max(substring(document_no from 8)::integer)
FROM __FACTORY_SCHEMA__.warehouse_requisitions
WHERE document_no ~* '^ST-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,}$'
GROUP BY '20'||substring(document_no from 4 for 4)
ON CONFLICT(document_type,period_key,scope_key) DO UPDATE
SET last_seq=greatest(document_number_counters.last_seq,EXCLUDED.last_seq);
CREATE UNIQUE INDEX warehouse_requisition_number_all ON __FACTORY_SCHEMA__.warehouse_requisitions (lower(btrim(document_no)));
COMMIT;
