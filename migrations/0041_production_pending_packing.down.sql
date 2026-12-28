BEGIN;

SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';

SELECT pg_catalog.pg_advisory_xact_lock(20261203, 41);

-- ตรวจสอบฐานข้อมูลและสิทธิ์
DO $$
BEGIN
  IF current_database() <> 'production'
    OR current_user <> 'foliar_fertilizer_owner'
    OR NOT EXISTS (
      SELECT 1
      FROM pg_namespace
      WHERE nspname = 'foliar_fertilizer'
        AND pg_get_userbyid(nspowner) = current_user
    )
    OR to_regclass(
      'foliar_fertilizer.production_pending_packing_items'
    ) IS NULL
    OR to_regclass(
      'foliar_fertilizer.production_pending_packing_movements'
    ) IS NULL
    OR to_regclass(
      'foliar_fertilizer.production_pending_packing_history'
    ) IS NULL
  THEN
    RAISE EXCEPTION
      'Pending packing rollback preflight failed';
  END IF;
END $$;

-- ป้องกันการเพิ่มหรือแก้ไขข้อมูลระหว่างตรวจสอบ
LOCK TABLE
  foliar_fertilizer.production_pending_packing_items,
  foliar_fertilizer.production_pending_packing_movements,
  foliar_fertilizer.production_pending_packing_history
IN ACCESS EXCLUSIVE MODE;

-- ป้องกันการลบตารางที่มีข้อมูลอยู่
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM foliar_fertilizer.production_pending_packing_items
  )
  OR EXISTS (
    SELECT 1
    FROM foliar_fertilizer.production_pending_packing_movements
  )
  OR EXISTS (
    SELECT 1
    FROM foliar_fertilizer.production_pending_packing_history
  )
  THEN
    RAISE EXCEPTION
      'Cannot rollback pending packing: existing data detected';
  END IF;
END $$;

-- ลบตารางตามลำดับความสัมพันธ์
DROP TABLE foliar_fertilizer.production_pending_packing_history;

DROP TABLE foliar_fertilizer.production_pending_packing_movements;

DROP TABLE foliar_fertilizer.production_pending_packing_items;

-- ตรวจสอบผลหลังย้อน Migration
DO $$
BEGIN
  IF to_regclass(
    'foliar_fertilizer.production_pending_packing_items'
  ) IS NOT NULL
  OR to_regclass(
    'foliar_fertilizer.production_pending_packing_movements'
  ) IS NOT NULL
  OR to_regclass(
    'foliar_fertilizer.production_pending_packing_history'
  ) IS NOT NULL
  THEN
    RAISE EXCEPTION
      'Pending packing rollback postflight failed';
  END IF;
END $$;

COMMIT;