BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 28);
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('fertilizer_powder_mixing'));
SELECT pg_catalog.pg_advisory_xact_lock(20261125, pg_catalog.hashtext('production_quality'));
SELECT pg_catalog.pg_advisory_xact_lock(20261127, 1);
LOCK TABLE foliar_fertilizer.m_fertilizer_powder_mixing IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE foliar_fertilizer.m_production_quality IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE foliar_fertilizer.packaging_reports IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE foliar_fertilizer.packing_summaries IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
  IF current_database()<>'production' OR current_user<>'foliar_fertilizer_owner'
    OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='foliar_fertilizer' AND pg_get_userbyid(nspowner)=current_user) THEN
    RAISE EXCEPTION 'Unexpected migration target';
  END IF;
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.m_fertilizer_powder_mixing)
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.m_production_quality)
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.packaging_reports)
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.packing_summaries)
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations WHERE document_type IN ('fertilizer_powder_mixing','production_quality','packaging_report','packing_summary'))
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_counters WHERE document_type IN ('fertilizer_powder_mixing','production_quality','packaging_report','packing_summary') AND last_seq>0) THEN
    RAISE EXCEPTION 'Cannot roll back after documents, reservations, or counters exist; document history and uniqueness protection are retained';
  END IF;
END $$;
DROP INDEX foliar_fertilizer.production_quality_document_number_all;
DROP INDEX foliar_fertilizer.packaging_reports_document_no_all;
DROP INDEX foliar_fertilizer.packing_summaries_document_no_all;
DELETE FROM foliar_fertilizer.document_number_counters WHERE document_type IN ('fertilizer_powder_mixing','production_quality','packaging_report','packing_summary');
DELETE FROM foliar_fertilizer.document_number_settings WHERE document_type IN ('fertilizer_powder_mixing','production_quality','packaging_report','packing_summary');
COMMIT;
