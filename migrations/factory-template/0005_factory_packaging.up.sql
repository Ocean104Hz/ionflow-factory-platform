BEGIN;

CREATE TABLE __FACTORY_SCHEMA__.packaging_reports (
  id uuid PRIMARY KEY,
  profile_id text NOT NULL CHECK (profile_id IN ('ITECH','IFOAM')),
  document_no text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  actor_id bigint NOT NULL REFERENCES __FACTORY_SCHEMA__.app_users(id),
  deleted_at timestamptz
);
CREATE UNIQUE INDEX packaging_reports_document_no
  ON __FACTORY_SCHEMA__.packaging_reports (profile_id, lower(document_no))
  WHERE deleted_at IS NULL AND document_no <> '';

CREATE TABLE __FACTORY_SCHEMA__.packing_summaries (
  id uuid PRIMARY KEY,
  document_no text NOT NULL UNIQUE,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  actor_id bigint NOT NULL REFERENCES __FACTORY_SCHEMA__.app_users(id)
);

CREATE TABLE __FACTORY_SCHEMA__.packing_summary_reports (
  summary_id uuid NOT NULL REFERENCES __FACTORY_SCHEMA__.packing_summaries(id),
  report_id uuid PRIMARY KEY REFERENCES __FACTORY_SCHEMA__.packaging_reports(id)
);
CREATE INDEX packing_summary_reports_summary ON __FACTORY_SCHEMA__.packing_summary_reports (summary_id);

GRANT SELECT, INSERT, UPDATE ON __FACTORY_SCHEMA__.packaging_reports, __FACTORY_SCHEMA__.packing_summaries TO __FACTORY_APP__;
GRANT SELECT, INSERT, DELETE ON __FACTORY_SCHEMA__.packing_summary_reports TO __FACTORY_APP__;

COMMIT;
