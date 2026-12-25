BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 17);
ALTER TABLE __FACTORY_SCHEMA__.document_number_settings
  ADD COLUMN year_format text NOT NULL DEFAULT 'YY' CHECK (year_format IN ('YY','YYYY')),
  ADD COLUMN sequence_digits integer NOT NULL DEFAULT 3 CHECK (sequence_digits IN (3,4,5));
ALTER TABLE __FACTORY_SCHEMA__.document_number_reservations
  ADD COLUMN year_format text NOT NULL DEFAULT 'YY' CHECK (year_format IN ('YY','YYYY')),
  ADD COLUMN sequence_digits integer NOT NULL DEFAULT 3 CHECK (sequence_digits IN (3,4,5));
COMMIT;
