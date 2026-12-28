BEGIN;
ALTER TABLE __FACTORY_SCHEMA__.r_qc_receiving_sheet_lines
  ADD COLUMN material_name TEXT NOT NULL DEFAULT '';
COMMIT;
