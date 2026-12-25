BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 16);
CREATE TABLE __FACTORY_SCHEMA__.document_number_settings (
  document_type text PRIMARY KEY REFERENCES __FACTORY_SCHEMA__.app_modules(module_key),
  prefix text NOT NULL CHECK (prefix ~ '^[A-Z0-9/_-]{1,20}$'),
  updated_by bigint REFERENCES __FACTORY_SCHEMA__.app_users(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE __FACTORY_SCHEMA__.document_number_counters (
  document_type text NOT NULL REFERENCES __FACTORY_SCHEMA__.document_number_settings(document_type),
  period_key text NOT NULL CHECK (period_key ~ '^[0-9]{4}(0[1-9]|1[0-2])$'),
  scope_key text NOT NULL DEFAULT '',
  last_seq integer NOT NULL CHECK (last_seq BETWEEN 0 AND 999999999),
  PRIMARY KEY (document_type, period_key, scope_key)
);
CREATE TABLE __FACTORY_SCHEMA__.document_number_reservations (
  id uuid PRIMARY KEY,
  document_type text NOT NULL,
  period_key text NOT NULL,
  scope_key text NOT NULL DEFAULT '',
  prefix text NOT NULL CHECK (prefix ~ '^[A-Z0-9/_-]{1,20}$'),
  document_no text NOT NULL,
  document_date date NOT NULL,
  sequence integer NOT NULL CHECK (sequence BETWEEN 1 AND 999999999),
  reserved_by bigint NOT NULL REFERENCES __FACTORY_SCHEMA__.app_users(id),
  reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','used')),
  used_at timestamptz,
  used_document_id uuid,
  FOREIGN KEY (document_type, period_key, scope_key) REFERENCES __FACTORY_SCHEMA__.document_number_counters(document_type, period_key, scope_key),
  UNIQUE (document_type, document_no),
  UNIQUE (document_type, period_key, scope_key, sequence),
  UNIQUE (document_type, used_document_id),
  CHECK (document_no = upper(btrim(document_no))),
  CHECK (expires_at > reserved_at),
  CHECK ((status='reserved' AND used_at IS NULL AND used_document_id IS NULL) OR (status='used' AND used_at IS NOT NULL AND used_document_id IS NOT NULL))
);
CREATE INDEX document_number_active_owner_idx ON __FACTORY_SCHEMA__.document_number_reservations(document_type, reserved_by, expires_at) WHERE status='reserved';
-- NC is the only module connected by this first phase. Existing NC numbers are not rewritten.
INSERT INTO __FACTORY_SCHEMA__.document_number_settings(document_type,prefix) VALUES ('nc_reports','NC-');
GRANT SELECT, INSERT, UPDATE ON __FACTORY_SCHEMA__.document_number_settings, __FACTORY_SCHEMA__.document_number_counters, __FACTORY_SCHEMA__.document_number_reservations TO __FACTORY_APP__;
COMMIT;
