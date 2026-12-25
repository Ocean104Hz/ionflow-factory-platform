BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> '__FACTORY_OWNER__'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='__FACTORY_SCHEMA__' AND pg_get_userbyid(nspowner)=current_user)
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.app_modules WHERE module_key='production_reports' AND is_active)
    OR to_regclass('__FACTORY_SCHEMA__.production_v1_documents') IS NULL
    OR (SELECT count(*) FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='material_issues') <> 1 THEN
    RAISE EXCEPTION 'Unexpected Production Reports numbering target or missing migration 0023';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1);
INSERT INTO __FACTORY_SCHEMA__.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('production_reports','RP-','YY',3,false)
ON CONFLICT (document_type) DO NOTHING;
INSERT INTO __FACTORY_SCHEMA__.document_number_counters(document_type,period_key,scope_key,last_seq)
SELECT 'production_reports','20'||substring(document_no from 4 for 2)||substring(document_no from 6 for 2),'',
  max(substring(document_no from 8)::integer)
FROM __FACTORY_SCHEMA__.production_v1_documents
WHERE kind='report' AND document_no ~ '^RP-[0-9]{4}[0-9]{3,}$'
GROUP BY '20'||substring(document_no from 4 for 2)||substring(document_no from 6 for 2)
ON CONFLICT(document_type,period_key,scope_key) DO UPDATE
SET last_seq=greatest(document_number_counters.last_seq,EXCLUDED.last_seq);
COMMIT;
