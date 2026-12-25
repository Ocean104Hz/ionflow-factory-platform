BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> '__FACTORY_OWNER__'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='__FACTORY_SCHEMA__' AND pg_get_userbyid(nspowner)=current_user)
    OR to_regclass('__FACTORY_SCHEMA__.m_fertilizer_powder_mixing') IS NULL
    OR to_regclass('__FACTORY_SCHEMA__.m_production_quality') IS NULL
    OR to_regclass('__FACTORY_SCHEMA__.packaging_reports') IS NULL
    OR to_regclass('__FACTORY_SCHEMA__.packing_summaries') IS NULL
    OR NOT EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='material_requisitions')
    OR (SELECT count(*) FROM __FACTORY_SCHEMA__.app_modules WHERE module_key IN ('fertilizer_powder_mixing','production_quality','packaging_report','packing_summary') AND is_active) <> 4 THEN
    RAISE EXCEPTION 'Unexpected target or prerequisite migration 0027/settings missing; no changes made';
  END IF;
  IF EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='fertilizer_powder_mixing' AND (prefix<>'MIX-' OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code))
    OR EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='production_quality' AND (prefix<>'PQ-' OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code))
    OR EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='packaging_report' AND (prefix<>'PKG-' OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code))
    OR EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.document_number_settings WHERE document_type='packing_summary' AND (prefix<>'IT-' OR year_format<>'YY' OR sequence_digits<>3 OR use_warehouse_code)) THEN
    RAISE EXCEPTION 'Existing numbering settings conflict with the confirmed 0028 defaults';
  END IF;
  IF EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.m_fertilizer_powder_mixing WHERE btrim(document_number) ~ '^[0-9]{10,}$' AND btrim(document_number)::numeric > 999999999)
    OR EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.m_production_quality WHERE document_number ~* '^PQ-[0-9]{2}(0[1-9]|1[0-2])[0-9]{10,}$' AND substring(document_number from 9)::numeric > 999999999)
    OR EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.packaging_reports WHERE document_no ~* '^PKG-[0-9]{2}(0[1-9]|1[0-2])[0-9]{10,}$' AND substring(document_no from 10)::numeric > 999999999)
    OR EXISTS (SELECT 1 FROM __FACTORY_SCHEMA__.packing_summaries WHERE document_no ~* '^IT-[0-9]{2}(0[1-9]|1[0-2])[0-9]{10,}$' AND substring(document_no from 8)::numeric > 999999999) THEN
    RAISE EXCEPTION 'A historical sequence exceeds the shared counter range; review without rewriting documents';
  END IF;
  IF EXISTS (SELECT lower(btrim(document_number)) FROM __FACTORY_SCHEMA__.m_fertilizer_powder_mixing GROUP BY 1 HAVING count(*)>1)
    OR EXISTS (SELECT lower(btrim(document_number)) FROM __FACTORY_SCHEMA__.m_production_quality WHERE btrim(document_number)<>'' GROUP BY 1 HAVING count(*)>1)
    OR EXISTS (SELECT lower(btrim(document_no)) FROM __FACTORY_SCHEMA__.packaging_reports WHERE btrim(document_no)<>'' GROUP BY 1 HAVING count(*)>1)
    OR EXISTS (SELECT lower(btrim(document_no)) FROM __FACTORY_SCHEMA__.packing_summaries GROUP BY 1 HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Historical duplicate document numbers found; no documents will be rewritten';
  END IF;
END $$;

SELECT pg_catalog.pg_advisory_xact_lock(20261203, 28);
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('fertilizer_powder_mixing'));
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('production_quality'));
SELECT pg_catalog.pg_advisory_xact_lock(20261127, 1);
LOCK TABLE __FACTORY_SCHEMA__.m_fertilizer_powder_mixing IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE __FACTORY_SCHEMA__.m_production_quality IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE __FACTORY_SCHEMA__.packaging_reports IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE __FACTORY_SCHEMA__.packing_summaries IN SHARE ROW EXCLUSIVE MODE;

DO $$ BEGIN
  IF EXISTS (SELECT lower(btrim(document_number)) FROM __FACTORY_SCHEMA__.m_fertilizer_powder_mixing GROUP BY 1 HAVING count(*)>1)
    OR EXISTS (SELECT lower(btrim(document_number)) FROM __FACTORY_SCHEMA__.m_production_quality WHERE btrim(document_number)<>'' GROUP BY 1 HAVING count(*)>1)
    OR EXISTS (SELECT lower(btrim(document_no)) FROM __FACTORY_SCHEMA__.packaging_reports WHERE btrim(document_no)<>'' GROUP BY 1 HAVING count(*)>1)
    OR EXISTS (SELECT lower(btrim(document_no)) FROM __FACTORY_SCHEMA__.packing_summaries GROUP BY 1 HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Historical duplicates appeared during cutover; transaction rolled back';
  END IF;
END $$;

INSERT INTO __FACTORY_SCHEMA__.document_number_settings(document_type,prefix,year_format,sequence_digits,use_warehouse_code)
VALUES ('fertilizer_powder_mixing','MIX-','YY',3,false),
       ('production_quality','PQ-','YY',3,false),
       ('packaging_report','PKG-','YY',3,false),
       ('packing_summary','IT-','YY',3,false)
ON CONFLICT(document_type) DO NOTHING;

WITH legacy AS (
  SELECT 'fertilizer_powder_mixing'::text AS document_type,to_char(report_date,'YYYYMM') AS period_key,max(btrim(document_number)::integer) AS last_seq
  FROM __FACTORY_SCHEMA__.m_fertilizer_powder_mixing WHERE btrim(document_number) ~ '^[0-9]{1,9}$' GROUP BY 2
  UNION ALL
  SELECT 'production_quality','20'||substring(document_number from 4 for 4),max(substring(document_number from 8)::integer)
  FROM __FACTORY_SCHEMA__.m_production_quality WHERE document_number ~* '^PQ-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$' GROUP BY 2
  UNION ALL
  SELECT 'packaging_report','20'||substring(document_no from 5 for 4),max(substring(document_no from 9)::integer)
  FROM __FACTORY_SCHEMA__.packaging_reports WHERE document_no ~* '^PKG-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$' GROUP BY 2
  UNION ALL
  SELECT 'packing_summary','20'||substring(document_no from 4 for 4),max(substring(document_no from 8)::integer)
  FROM __FACTORY_SCHEMA__.packing_summaries WHERE document_no ~* '^IT-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,9}$' GROUP BY 2
)
INSERT INTO __FACTORY_SCHEMA__.document_number_counters(document_type,period_key,scope_key,last_seq)
SELECT document_type,period_key,'',last_seq FROM legacy
ON CONFLICT(document_type,period_key,scope_key) DO UPDATE
SET last_seq=greatest(document_number_counters.last_seq,EXCLUDED.last_seq);

CREATE UNIQUE INDEX production_quality_document_number_all
  ON __FACTORY_SCHEMA__.m_production_quality (lower(btrim(document_number))) WHERE btrim(document_number)<>'';
CREATE UNIQUE INDEX packaging_reports_document_no_all
  ON __FACTORY_SCHEMA__.packaging_reports (lower(btrim(document_no))) WHERE btrim(document_no)<>'';
CREATE UNIQUE INDEX packing_summaries_document_no_all
  ON __FACTORY_SCHEMA__.packing_summaries (lower(btrim(document_no)));
COMMIT;
