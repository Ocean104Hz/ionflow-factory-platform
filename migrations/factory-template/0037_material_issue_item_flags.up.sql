BEGIN;
ALTER TABLE __FACTORY_SCHEMA__.r_material_issue_items
  ADD COLUMN is_damaged boolean NOT NULL DEFAULT false,
  ADD COLUMN is_additional boolean NOT NULL DEFAULT false;
ALTER TABLE __FACTORY_SCHEMA__.r_material_issue_items
  ADD CONSTRAINT material_issue_items_one_flag_check CHECK (NOT (is_damaged AND is_additional));
COMMIT;
