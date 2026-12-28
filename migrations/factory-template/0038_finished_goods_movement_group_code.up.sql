BEGIN;
ALTER TABLE __FACTORY_SCHEMA__.finished_goods_movement_report_lines
  ADD COLUMN group_code text NOT NULL DEFAULT '' CONSTRAINT finished_goods_movement_lines_group_code_check CHECK (length(group_code) <= 100);
COMMIT;
