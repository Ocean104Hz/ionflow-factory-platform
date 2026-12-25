BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> '__FACTORY_OWNER__'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='__FACTORY_SCHEMA__' AND pg_get_userbyid(nspowner)=current_user)
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='production_reports')
    OR (SELECT count(*) FROM __FACTORY_SCHEMA__.app_modules WHERE module_key IN ('sample_submissions','qc_organic_fertilizer') AND is_active) <> 2
    OR to_regclass('__FACTORY_SCHEMA__.qc_documents') IS NULL THEN
    RAISE EXCEPTION 'Unexpected target or missing migration 0024 / active QC modules';
  END IF;
  IF EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='sample_submissions'
      AND (prefix<>'SS-' OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code))
    OR EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='qc_organic_fertilizer'
      AND (prefix<>'QC-OF-' OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code)) THEN
    RAISE EXCEPTION 'Existing sample/QC number settings conflict with the confirmed defaults';
  END IF;
END $$;
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('qc_organic_fertilizer'));
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('sample_submissions'));
LOCK TABLE __FACTORY_SCHEMA__.qc_documents IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT kind,lower(btrim(payload->>'doc_no')) FROM __FACTORY_SCHEMA__.qc_documents
      WHERE kind IN ('sample_submissions','qc_organic_fertilizer') AND btrim(payload->>'doc_no')<>''
      GROUP BY kind,lower(btrim(payload->>'doc_no')) HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Duplicate sample/QC document numbers exist; no historical numbers will be changed';
  END IF;
END $$;
INSERT INTO __FACTORY_SCHEMA__.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('sample_submissions','SS-','YY',3,false),('qc_organic_fertilizer','QC-OF-','YY',3,false)
ON CONFLICT(document_type) DO NOTHING;
INSERT INTO __FACTORY_SCHEMA__.document_number_counters(document_type,period_key,scope_key,last_seq)
SELECT kind,'20'||substring(document_no from length(prefix)+1 for 2)||substring(document_no from length(prefix)+3 for 2),'',
  max(substring(document_no from length(prefix)+5)::integer)
FROM (
  SELECT kind,payload->>'doc_no' AS document_no,CASE kind WHEN 'sample_submissions' THEN 'SS-' ELSE 'QC-OF-' END AS prefix,
    CASE kind WHEN 'sample_submissions' THEN payload->>'doc_date' ELSE payload->>'date' END AS document_date
  FROM __FACTORY_SCHEMA__.qc_documents WHERE kind IN ('sample_submissions','qc_organic_fertilizer')
) docs
WHERE left(document_no,length(prefix))=prefix AND substring(document_no from length(prefix)+1) ~ '^[0-9]{4}[0-9]{3,}$'
GROUP BY kind,prefix,'20'||substring(document_no from length(prefix)+1 for 2)||substring(document_no from length(prefix)+3 for 2)
ON CONFLICT(document_type,period_key,scope_key) DO UPDATE
SET last_seq=greatest(document_number_counters.last_seq,EXCLUDED.last_seq);
CREATE UNIQUE INDEX qc_documents_sample_number_all
  ON __FACTORY_SCHEMA__.qc_documents (kind,lower(btrim(payload->>'doc_no')))
  WHERE kind IN ('sample_submissions','qc_organic_fertilizer') AND btrim(payload->>'doc_no')<>'';
COMMIT;
