BEGIN;

-- Verify the migration target and roles.
DO $$
BEGIN
  IF current_database() <> 'production' THEN
    RAISE EXCEPTION 'Migration must run on database production';
  END IF;

  IF current_user <> '__FACTORY_OWNER__' THEN
    RAISE EXCEPTION 'Migration must run as __FACTORY_OWNER__';
  END IF;

  IF to_regnamespace('__FACTORY_SCHEMA__') IS NULL THEN
    RAISE EXCEPTION 'Schema __FACTORY_SCHEMA__ does not exist';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_roles
    WHERE rolname = '__FACTORY_APP__'
  ) THEN
    RAISE EXCEPTION 'Runtime role __FACTORY_APP__ does not exist';
  END IF;
END $$;


-- ==================================================
-- 1. STOCK CUSTOMER MASTER
-- ==================================================

CREATE TABLE __FACTORY_SCHEMA__.m_stock_customers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  customer_code text UNIQUE,
  name text NOT NULL,
  note text,

  is_active boolean NOT NULL DEFAULT true,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);


-- ==================================================
-- 2. STOCK ITEM MASTER
-- ==================================================

CREATE TABLE __FACTORY_SCHEMA__.m_stock_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  item_code text,
  legacy_code text,

  item_type text NOT NULL CHECK (
    item_type IN (
      'RM',
      'WIP',
      'PACKAGING',
      'FG'
    )
  ),

  name text NOT NULL,
  item_group text,
  added_date date,
  specification text,
  stock_unit text NOT NULL,
  safety_stock_qty numeric,

  note text,
  is_active boolean NOT NULL DEFAULT true,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);


-- ==================================================
-- 3. STOCK LOCATION MASTER
-- ==================================================

CREATE TABLE __FACTORY_SCHEMA__.m_stock_locations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  location_code text NOT NULL UNIQUE,
  name text NOT NULL,
  note text,

  is_active boolean NOT NULL DEFAULT true,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);


-- ==================================================
-- 4. STOCK DOCUMENT MASTER
-- ==================================================

CREATE TABLE __FACTORY_SCHEMA__.m_stock_documents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  document_type text NOT NULL CHECK (
    document_type IN (
      'SO',
      'OPENING',
      'RECEIPT',
      'ISSUE',
      'TRANSFER',
      'COUNT',
      'ADJUSTMENT',
      'SNAPSHOT'
    )
  ),

  document_no text,
  document_date date,

  customer_id bigint
    REFERENCES __FACTORY_SCHEMA__.m_stock_customers(id)
    ON DELETE RESTRICT,

  reference_document_id bigint
    REFERENCES __FACTORY_SCHEMA__.m_stock_documents(id)
    ON DELETE RESTRICT,

  source_group_code text,

  status text NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN (
      'DRAFT',
      'CONFIRMED',
      'CANCELLED'
    )
  ),

  note text,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);


-- ==================================================
-- 5. STOCK DOCUMENT LINES
-- ==================================================

CREATE TABLE __FACTORY_SCHEMA__.r_stock_document_lines (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  -- Document and item
  document_id bigint NOT NULL
    REFERENCES __FACTORY_SCHEMA__.m_stock_documents(id)
    ON DELETE RESTRICT,

  line_no integer NOT NULL CHECK (line_no > 0),

  item_id bigint
    REFERENCES __FACTORY_SCHEMA__.m_stock_items(id)
    ON DELETE RESTRICT,

  source_line_id bigint
    REFERENCES __FACTORY_SCHEMA__.r_stock_document_lines(id)
    ON DELETE RESTRICT,

  -- Stock ownership
  owner_kind text NOT NULL DEFAULT 'UNKNOWN' CHECK (
    owner_kind IN (
      'COMPANY',
      'CUSTOMER',
      'UNKNOWN'
    )
  ),

  owner_customer_id bigint
    REFERENCES __FACTORY_SCHEMA__.m_stock_customers(id)
    ON DELETE RESTRICT,

  -- Stock locations
  from_location_id bigint
    REFERENCES __FACTORY_SCHEMA__.m_stock_locations(id)
    ON DELETE RESTRICT,

  to_location_id bigint
    REFERENCES __FACTORY_SCHEMA__.m_stock_locations(id)
    ON DELETE RESTRICT,

  count_location_id bigint
    REFERENCES __FACTORY_SCHEMA__.m_stock_locations(id)
    ON DELETE RESTRICT,

  -- Stock movement
  occurred_on date,
  quantity numeric CHECK (quantity > 0),
  unit text,
  reason_code text,

  -- Stock counting
  counted_qty numeric CHECK (counted_qty >= 0),
  book_qty_at_count numeric,

  -- Cost information
  unit_cost numeric,
  cost_amount numeric,
  packing_price numeric,
  packing_cost numeric,
  packing_fee numeric,
  packing_fee_cost numeric,
  weight_tonnes numeric,

  -- Excel source information
  source_file_name text,
  source_sheet_name text,
  source_cell_range text,
  source_data json,

  note text,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Constraints
  UNIQUE (document_id, line_no),

  CHECK (
    (
      owner_kind = 'CUSTOMER'
      AND owner_customer_id IS NOT NULL
    )
    OR
    (
      owner_kind IN ('COMPANY', 'UNKNOWN')
      AND owner_customer_id IS NULL
    )
  ),

  CHECK (from_location_id <> to_location_id)
);


-- ==================================================
-- 6. STOCK RAW MATERIAL CODE MASTER
-- ==================================================

CREATE TABLE __FACTORY_SCHEMA__.m_stock_raw_material_codes (
  code text PRIMARY KEY,

  name text NOT NULL,

  category_code text NOT NULL,
  category_name text NOT NULL,

  is_active boolean NOT NULL DEFAULT true,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CHECK (TRIM(code) <> ''),
  CHECK (TRIM(name) <> ''),
  CHECK (TRIM(category_code) <> ''),
  CHECK (TRIM(category_name) <> '')
);


-- ==================================================
-- 7. INDEXES
-- ==================================================

CREATE INDEX idx_m_stock_items_item_type
  ON __FACTORY_SCHEMA__.m_stock_items (
    item_type
  );

CREATE INDEX idx_m_stock_documents_type_status_date
  ON __FACTORY_SCHEMA__.m_stock_documents (
    document_type,
    status,
    document_date
  );

CREATE INDEX idx_m_stock_documents_so_group_date
  ON __FACTORY_SCHEMA__.m_stock_documents (
    source_group_code,
    document_date
  )
  WHERE document_type = 'SO';

CREATE INDEX idx_r_stock_document_lines_item_date
  ON __FACTORY_SCHEMA__.r_stock_document_lines (
    item_id,
    occurred_on
  );

CREATE INDEX idx_r_stock_document_lines_owner_customer
  ON __FACTORY_SCHEMA__.r_stock_document_lines (
    owner_customer_id
  );


-- ==================================================
-- 8. DATABASE PERMISSIONS
-- ==================================================

REVOKE ALL ON TABLE
  __FACTORY_SCHEMA__.m_stock_customers,
  __FACTORY_SCHEMA__.m_stock_items,
  __FACTORY_SCHEMA__.m_stock_locations,
  __FACTORY_SCHEMA__.m_stock_documents,
  __FACTORY_SCHEMA__.r_stock_document_lines,
  __FACTORY_SCHEMA__.m_stock_raw_material_codes
FROM PUBLIC;


REVOKE ALL ON SEQUENCE
  __FACTORY_SCHEMA__.m_stock_customers_id_seq,
  __FACTORY_SCHEMA__.m_stock_items_id_seq,
  __FACTORY_SCHEMA__.m_stock_locations_id_seq,
  __FACTORY_SCHEMA__.m_stock_documents_id_seq,
  __FACTORY_SCHEMA__.r_stock_document_lines_id_seq
FROM PUBLIC;


GRANT USAGE ON SCHEMA __FACTORY_SCHEMA__
TO __FACTORY_APP__;


GRANT SELECT, INSERT, UPDATE ON TABLE
  __FACTORY_SCHEMA__.m_stock_customers,
  __FACTORY_SCHEMA__.m_stock_items,
  __FACTORY_SCHEMA__.m_stock_locations,
  __FACTORY_SCHEMA__.m_stock_documents,
  __FACTORY_SCHEMA__.r_stock_document_lines
TO __FACTORY_APP__;


GRANT SELECT ON TABLE
  __FACTORY_SCHEMA__.m_stock_raw_material_codes
TO __FACTORY_APP__;


GRANT USAGE ON SEQUENCE
  __FACTORY_SCHEMA__.m_stock_customers_id_seq,
  __FACTORY_SCHEMA__.m_stock_items_id_seq,
  __FACTORY_SCHEMA__.m_stock_locations_id_seq,
  __FACTORY_SCHEMA__.m_stock_documents_id_seq,
  __FACTORY_SCHEMA__.r_stock_document_lines_id_seq
TO __FACTORY_APP__;


COMMIT;