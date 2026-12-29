BEGIN;

SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';

SELECT pg_catalog.pg_advisory_xact_lock(20261203, 41);

-- =========================================================
-- 1. ตรวจสอบฐานข้อมูลและสิทธิ์
-- =========================================================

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
      'foliar_fertilizer.production_pending_packing'
    ) IS NULL
  THEN
    RAISE EXCEPTION
      'Pending packing rollback preflight failed';
  END IF;
END $$;

-- =========================================================
-- 2. ป้องกันการแก้ไขข้อมูลระหว่างตรวจสอบ
-- =========================================================

LOCK TABLE
  foliar_fertilizer.production_pending_packing
IN ACCESS EXCLUSIVE MODE;

-- =========================================================
-- 3. ป้องกันการลบตารางที่มีข้อมูล
-- =========================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM foliar_fertilizer.production_pending_packing
  )
  THEN
    RAISE EXCEPTION
      'Cannot rollback pending packing: existing data detected';
  END IF;
END $$;

-- =========================================================
-- 4. ลบตารางสินค้ารอบรรจุ
-- =========================================================

DROP TABLE
  foliar_fertilizer.production_pending_packing;

-- =========================================================
-- 5. ตรวจสอบผลหลังย้อน Migration
-- =========================================================

DO $$
BEGIN
  IF to_regclass(
    'foliar_fertilizer.production_pending_packing'
  ) IS NOT NULL
  THEN
    RAISE EXCEPTION
      'Pending packing rollback postflight failed';
  END IF;
END $$;

COMMIT;