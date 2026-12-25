BEGIN;
CREATE TABLE __FACTORY_SCHEMA__.sample_submission_log_attachments (
  id uuid PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES __FACTORY_SCHEMA__.qc_documents(id),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 255),
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp','application/pdf')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  object_path text NOT NULL UNIQUE,
  bucket_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz
);
CREATE INDEX sample_submission_log_attachments_document_idx ON __FACTORY_SCHEMA__.sample_submission_log_attachments(document_id) WHERE removed_at IS NULL;
GRANT SELECT, INSERT, UPDATE ON __FACTORY_SCHEMA__.sample_submission_log_attachments TO __FACTORY_APP__;
COMMIT;
