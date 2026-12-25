BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(20261203, 18);
ALTER TABLE __FACTORY_SCHEMA__.document_number_settings
  ADD COLUMN use_warehouse_code boolean NOT NULL DEFAULT false;
ALTER TABLE __FACTORY_SCHEMA__.document_number_reservations
  ADD COLUMN warehouse_code text NOT NULL DEFAULT '' CHECK (warehouse_code = '' OR warehouse_code ~ '^[A-Z0-9_-]{1,30}$');
COMMIT;
