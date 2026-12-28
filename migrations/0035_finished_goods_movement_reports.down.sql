-- Only reversible while no report has ever been saved and no other role was given access.
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN
  IF current_database() <> 'production' OR current_user <> 'foliar_fertilizer_owner' THEN
    RAISE EXCEPTION 'Unexpected target';
  END IF;
END $$;
LOCK TABLE foliar_fertilizer.finished_goods_movement_reports IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.finished_goods_movement_reports)
    OR EXISTS (SELECT 1 FROM foliar_fertilizer.app_role_modules rm JOIN foliar_fertilizer.app_roles r ON r.id=rm.role_id
      WHERE rm.module_key='finished_goods_movements' AND r.code<>'factory_admin') THEN
    RAISE EXCEPTION 'Reports or extra access exist; rollback refused';
  END IF;
END $$;
DROP TABLE foliar_fertilizer.finished_goods_movement_report_lines;
DROP TABLE foliar_fertilizer.finished_goods_movement_reports;
DELETE FROM foliar_fertilizer.app_role_modules WHERE module_key='finished_goods_movements';
DELETE FROM foliar_fertilizer.app_modules WHERE module_key='finished_goods_movements';
COMMIT;
