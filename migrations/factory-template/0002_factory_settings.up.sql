BEGIN;

CREATE TABLE __FACTORY_SCHEMA__.settings_masters (
  id text PRIMARY KEY,
  kind text NOT NULL,
  code text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, code)
);

GRANT SELECT, INSERT, UPDATE ON __FACTORY_SCHEMA__.settings_masters TO __FACTORY_APP__;

CREATE TABLE __FACTORY_SCHEMA__.factory_branding (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE TABLE __FACTORY_SCHEMA__.purchasing_documents (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('pr','po')),
  document_no text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  deleted boolean NOT NULL DEFAULT false
);

CREATE UNIQUE INDEX purchasing_document_number
  ON __FACTORY_SCHEMA__.purchasing_documents (kind, lower(document_no));

CREATE TABLE __FACTORY_SCHEMA__.purchasing_history (
  id uuid PRIMARY KEY,
  document_id text NOT NULL REFERENCES __FACTORY_SCHEMA__.purchasing_documents(id),
  actor_id bigint NOT NULL REFERENCES __FACTORY_SCHEMA__.app_users(id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object')
);

GRANT SELECT, INSERT, UPDATE ON __FACTORY_SCHEMA__.factory_branding, __FACTORY_SCHEMA__.purchasing_documents TO __FACTORY_APP__;
GRANT SELECT, INSERT ON __FACTORY_SCHEMA__.purchasing_history TO __FACTORY_APP__;

COMMIT;
