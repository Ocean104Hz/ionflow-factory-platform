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
    OR NOT EXISTS (
      SELECT 1
      FROM pg_roles
      WHERE rolname = 'foliar_fertilizer_app'
    )
    OR to_regclass(
      'foliar_fertilizer.production_v1_documents'
    ) IS NULL
    OR to_regclass(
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
      'Pending packing migration preflight failed';
  END IF;
END $$;

-- =========================================================
-- 2. ตารางสินค้ารอบรรจุ
-- =========================================================

CREATE TABLE IF NOT EXISTS
  foliar_fertilizer.production_pending_packing (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    -- ใบสั่งผลิตต้นทาง
    production_order_id text NOT NULL UNIQUE,
    document_no text NOT NULL,
    production_date date NOT NULL,

    -- ข้อมูลสินค้า
    code_new text,
    code_old text,
    product_name text NOT NULL,
    unit text NOT NULL,

    -- รับเข้า
    received_quantity numeric NOT NULL DEFAULT 0,

    -- จ่ายออก
    used_for_production numeric NOT NULL DEFAULT 0,
    used_for_packaging numeric NOT NULL DEFAULT 0,
    other_issues numeric NOT NULL DEFAULT 0,

    -- โอนสินค้า
    transfer_kan_1 numeric NOT NULL DEFAULT 0,
    transfer_kan_3 numeric NOT NULL DEFAULT 0,
    transfer_ico numeric NOT NULL DEFAULT 0,
    transfer_bio numeric NOT NULL DEFAULT 0,

    -- วันที่สร้างและแก้ไข
    created_at timestamptz NOT NULL
      DEFAULT clock_timestamp(),

    updated_at timestamptz NOT NULL
      DEFAULT clock_timestamp(),

    -- ต้องมีรหัสสินค้าอย่างน้อยหนึ่งรหัส
    CONSTRAINT pending_packing_has_code
      CHECK (
        code_new IS NOT NULL
        OR code_old IS NOT NULL
      ),

    -- ป้องกันจำนวนติดลบ
    CONSTRAINT pending_packing_quantity_check
      CHECK (
        received_quantity >= 0
        AND received_quantity < 'Infinity'::numeric
        AND used_for_production >= 0
        AND used_for_packaging >= 0
        AND other_issues >= 0
        AND transfer_kan_1 >= 0
        AND transfer_kan_3 >= 0
        AND transfer_ico >= 0
        AND transfer_bio >= 0
      ),

    -- ป้องกันยอดคงเหลือติดลบ
    CONSTRAINT pending_packing_balance_check
      CHECK (
        received_quantity >= (
          used_for_production
          + used_for_packaging
          + other_issues
          + transfer_kan_1
          + transfer_kan_3
          + transfer_ico
          + transfer_bio
        )
      )
  );

-- =========================================================
-- 3. Index สำหรับค้นหาข้อมูล
-- =========================================================

CREATE INDEX IF NOT EXISTS pending_packing_date_idx
  ON foliar_fertilizer.production_pending_packing (
    production_date
  );

CREATE INDEX IF NOT EXISTS pending_packing_document_no_idx
  ON foliar_fertilizer.production_pending_packing (
    document_no
  );

-- =========================================================
-- 4. กำหนดสิทธิ์ Application
-- =========================================================

GRANT SELECT, INSERT, UPDATE, DELETE
ON foliar_fertilizer.production_pending_packing
TO foliar_fertilizer_app;

-- =========================================================
-- 5. ตรวจสอบหลังสร้างตาราง
-- =========================================================

DO $$
DECLARE
  actual_columns text[];
  expected_columns text[] := ARRAY[
    'id',
    'production_order_id',
    'document_no',
    'production_date',
    'code_new',
    'code_old',
    'product_name',
    'unit',
    'received_quantity',
    'used_for_production',
    'used_for_packaging',
    'other_issues',
    'transfer_kan_1',
    'transfer_kan_3',
    'transfer_ico',
    'transfer_bio',
    'created_at',
    'updated_at'
  ];
BEGIN
  SELECT array_agg(
    column_name::text
    ORDER BY ordinal_position
  )
  INTO actual_columns
  FROM information_schema.columns
  WHERE table_schema = 'foliar_fertilizer'
    AND table_name = 'production_pending_packing';

  IF to_regclass(
    'foliar_fertilizer.production_pending_packing'
  ) IS NULL
  OR actual_columns IS DISTINCT FROM expected_columns
  OR NOT has_table_privilege(
    'foliar_fertilizer_app',
    'foliar_fertilizer.production_pending_packing',
    'SELECT'
  )
  OR NOT has_table_privilege(
    'foliar_fertilizer_app',
    'foliar_fertilizer.production_pending_packing',
    'INSERT'
  )
  OR NOT has_table_privilege(
    'foliar_fertilizer_app',
    'foliar_fertilizer.production_pending_packing',
    'UPDATE'
  )
  OR NOT has_table_privilege(
    'foliar_fertilizer_app',
    'foliar_fertilizer.production_pending_packing',
    'DELETE'
  )
  THEN
    RAISE EXCEPTION
      'Pending packing migration postflight failed';
  END IF;
END $$;

COMMIT;