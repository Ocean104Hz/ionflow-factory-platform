BEGIN;

SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';

SELECT pg_catalog.pg_advisory_xact_lock(20261203, 41);

-- ตรวจสอบฐานข้อมูลและสิทธิ์ก่อนสร้างตาราง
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
-- 1. ทะเบียนสินค้ารอบรรจุ
-- =========================================================

CREATE TABLE foliar_fertilizer.production_pending_packing_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  code_new text UNIQUE
    CHECK (
      code_new <> ''
      AND code_new = upper(btrim(code_new))
    ),

  code_old text CHECK (code_old <> '' AND code_old = upper(btrim(code_old))),
  CONSTRAINT pending_packing_item_has_code CHECK (code_new IS NOT NULL OR code_old IS NOT NULL),

  name text NOT NULL
    CHECK (btrim(name) <> ''),

  unit text NOT NULL
    CHECK (btrim(unit) <> ''),

  is_active boolean NOT NULL DEFAULT true,

  created_at timestamptz NOT NULL
    DEFAULT clock_timestamp(),

  updated_at timestamptz NOT NULL
    DEFAULT clock_timestamp()
);

-- =========================================================
-- 2. รายการเคลื่อนไหวสินค้ารอบรรจุ
-- =========================================================

CREATE TABLE foliar_fertilizer.production_pending_packing_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  item_id uuid NOT NULL
    REFERENCES foliar_fertilizer.production_pending_packing_items(id)
    ON DELETE RESTRICT,

  movement_date date NOT NULL,

  movement_type text NOT NULL
    CHECK (
      movement_type IN (
        'OPENING_BALANCE',
        'RECEIVED',
        'USED_FOR_PRODUCTION',
        'USED_FOR_PACKAGING',
        'OTHER_ISSUES',
        'TRANSFER_KAN_1',
        'TRANSFER_KAN_3',
        'TRANSFER_ICO',
        'TRANSFER_BIO'
      )
    ),

  quantity numeric NOT NULL
    CHECK (
      quantity >= 0
      AND quantity < 'Infinity'::numeric
      AND (
        movement_type = 'OPENING_BALANCE'
        OR quantity > 0
      )
    ),

  source_type text NOT NULL
    CHECK (btrim(source_type) <> ''),

  source_document_id text NOT NULL
    CHECK (btrim(source_document_id) <> ''),

  source_document_no text,

  source_line_id text NOT NULL
    CHECK (btrim(source_line_id) <> ''),

  status text NOT NULL DEFAULT 'CONFIRMED'
    CHECK (
      status IN (
        'CONFIRMED',
        'CANCELLED'
      )
    ),

  remark text NOT NULL DEFAULT '',

  created_at timestamptz NOT NULL
    DEFAULT clock_timestamp(),

  updated_at timestamptz NOT NULL
    DEFAULT clock_timestamp(),

  CONSTRAINT pending_packing_source_unique
    UNIQUE (
      source_type,
      source_document_id,
      source_line_id,
      movement_type
    )
);

-- =========================================================
-- 3. ประวัติการเปลี่ยนแปลง
-- =========================================================

CREATE TABLE foliar_fertilizer.production_pending_packing_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  movement_id uuid NOT NULL
    REFERENCES foliar_fertilizer.production_pending_packing_movements(id)
    ON DELETE RESTRICT,

  action text NOT NULL
    CHECK (
      action IN (
        'CREATE',
        'UPDATE',
        'CANCEL'
      )
    ),

  before_data jsonb,

  after_data jsonb NOT NULL
    CHECK (jsonb_typeof(after_data) = 'object'),

  changed_by bigint NOT NULL
    REFERENCES foliar_fertilizer.app_users(id),

  created_at timestamptz NOT NULL
    DEFAULT clock_timestamp(),

  CHECK (
    (
      action = 'CREATE'
      AND before_data IS NULL
    )
    OR (
      action IN ('UPDATE', 'CANCEL')
      AND before_data IS NOT NULL
      AND jsonb_typeof(before_data) = 'object'
    )
  )
);

-- =========================================================
-- 4. Index สำหรับค้นหาและคำนวณยอด
-- =========================================================

-- Orders can arrive with only the legacy product code.
CREATE UNIQUE INDEX pending_packing_items_old_only_idx
  ON foliar_fertilizer.production_pending_packing_items(code_old)
  WHERE code_new IS NULL;

CREATE INDEX pending_packing_items_name_idx
  ON foliar_fertilizer.production_pending_packing_items(name);

CREATE INDEX pending_packing_movements_item_date_idx
  ON foliar_fertilizer.production_pending_packing_movements(
    item_id,
    movement_date
  )
  WHERE status = 'CONFIRMED';

CREATE INDEX pending_packing_movements_date_idx
  ON foliar_fertilizer.production_pending_packing_movements(
    movement_date,
    movement_type
  )
  WHERE status = 'CONFIRMED';

CREATE UNIQUE INDEX pending_packing_opening_unique_idx
  ON foliar_fertilizer.production_pending_packing_movements(
    item_id
  )
  WHERE movement_type = 'OPENING_BALANCE'
    AND status = 'CONFIRMED';

CREATE INDEX pending_packing_history_movement_idx
  ON foliar_fertilizer.production_pending_packing_history(
    movement_id,
    created_at DESC
  );

-- =========================================================
-- 5. กำหนดสิทธิ์ Application
-- =========================================================

GRANT SELECT, INSERT, UPDATE
ON foliar_fertilizer.production_pending_packing_items
TO foliar_fertilizer_app;

GRANT SELECT, INSERT, UPDATE
ON foliar_fertilizer.production_pending_packing_movements
TO foliar_fertilizer_app;

GRANT SELECT, INSERT
ON foliar_fertilizer.production_pending_packing_history
TO foliar_fertilizer_app;

-- =========================================================
-- 6. ตรวจสอบหลังสร้างตาราง
-- =========================================================

DO $$
BEGIN
  IF to_regclass(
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
      'Pending packing migration postflight failed';
  END IF;
END $$;

COMMIT;
