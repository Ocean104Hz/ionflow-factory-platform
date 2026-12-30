
import "server-only";

import type { PoolClient } from "pg";

export const PENDING_PACKING_OPENING_DATE = "2026-01-01";

// =========================================================
// Types
// =========================================================

export type PendingPackingRecord = {
  id: string;
  production_order_id: string;
  document_no: string;
  production_date: string;

  code_new: string | null;
  code_old: string | null;
  product_name: string;
  unit: string;

  received_quantity: string;
  used_for_production: string;
  used_for_packaging: string;
  other_issues: string;

  transfer_kan_1: string;
  transfer_kan_3: string;
  transfer_ico: string;
  transfer_bio: string;

  closing_balance: string;

  created_at: string;
  updated_at: string;
};

export type PendingPackingOrderInput = {
  productionOrderId: string;
  documentNo: string;
  productionDate: string;

  codeNew?: string | null;
  codeOld?: string | null;
  productName: string;
  unit: string;

  receivedQuantity: string;
};

export type PendingPackingUsageInput = {
  productionOrderId: string;

  usedForProduction: string;
  usedForPackaging: string;
  otherIssues: string;

  transferKan1: string;
  transferKan3: string;
  transferIco: string;
  transferBio: string;
};

// =========================================================
// Error
// =========================================================

export class PendingPackingError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
    this.name = "PendingPackingError";
  }
}

// =========================================================
// Validation
// =========================================================

function requiredText(
  value: string,
  label: string,
): string {
  const normalized = value.trim();

  if (!normalized) {
    throw new PendingPackingError(
      `กรุณาระบุ${label}`,
    );
  }

  return normalized;
}

function normalizeCode(
  value?: string | null,
): string | null {
  return value?.trim().toUpperCase() || null;
}

function validateDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new PendingPackingError(
      "รูปแบบวันที่ไม่ถูกต้อง",
    );
  }

  const date = new Date(
    `${value}T00:00:00.000Z`,
  );

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new PendingPackingError(
      "วันที่ไม่ถูกต้อง",
    );
  }

  if (value < PENDING_PACKING_OPENING_DATE) {
    throw new PendingPackingError(
      `ไม่สามารถบันทึกก่อนวันเปิด Stock ${PENDING_PACKING_OPENING_DATE}`,
    );
  }

  return value;
}

function validateQuantity(
  value: string,
  label: string,
  allowZero = true,
): string {
  const quantity = value.trim();

  if (!/^\d+(?:\.\d+)?$/.test(quantity)) {
    throw new PendingPackingError(
      `${label}ต้องเป็นตัวเลขที่ไม่ติดลบ`,
    );
  }

  if (!allowZero && !/[1-9]/.test(quantity)) {
    throw new PendingPackingError(
      `${label}ต้องมากกว่า 0`,
    );
  }

  return quantity;
}

// =========================================================
// Transaction lock
// =========================================================

// Write functions must be called inside a transaction.

export async function lockPendingPacking(
  client: PoolClient,
): Promise<void> {
  await client.query(
    "SELECT pg_advisory_xact_lock($1, $2)",
    [20261203, 35],
  );
  // All writers take the original lock first, then the movement ledger lock.
  await client.query("SELECT pg_catalog.pg_advisory_xact_lock(20261203, 41)");
}

// =========================================================
// SQL fields
// =========================================================

// Existing legacy qualifier. The scoped business client maps it to the
// authenticated factory schema before execution. Never accept a table from a request.
const ORDER_TABLE = "foliar_fertilizer.production_pending_packing";
const ITEMS_TABLE = `${ORDER_TABLE}_items`;
const MOVEMENTS_TABLE = `${ORDER_TABLE}_movements`;
const HISTORY_TABLE = `${ORDER_TABLE}_history`;

const TOTAL_USAGE_SQL = `
  (
    used_for_production
    + used_for_packaging
    + other_issues
    + transfer_kan_1
    + transfer_kan_3
    + transfer_ico
    + transfer_bio
  )
`;

const RECORD_FIELDS = `
  id,
  production_order_id,
  document_no,
  production_date::text AS production_date,

  code_new,
  code_old,
  product_name,
  unit,

  received_quantity::text AS received_quantity,
  used_for_production::text AS used_for_production,
  used_for_packaging::text AS used_for_packaging,
  other_issues::text AS other_issues,

  transfer_kan_1::text AS transfer_kan_1,
  transfer_kan_3::text AS transfer_kan_3,
  transfer_ico::text AS transfer_ico,
  transfer_bio::text AS transfer_bio,

  (
    received_quantity - ${TOTAL_USAGE_SQL}
  )::text AS closing_balance,

  created_at::text AS created_at,
  updated_at::text AS updated_at
`;

// =========================================================
// Read by production order
// =========================================================

export async function readPendingPackingByOrder(
  client: PoolClient,
  productionOrderId: string,
): Promise<PendingPackingRecord | null> {
  const orderId = requiredText(
    productionOrderId,
    "รหัสใบสั่งผลิต",
  );

  const result =
    await client.query<PendingPackingRecord>(
      `
        SELECT ${RECORD_FIELDS}
        FROM ${ORDER_TABLE}
        WHERE production_order_id = $1
      `,
      [orderId],
    );

  return result.rows[0] ?? null;
}

// =========================================================
// Create or update from production order
// =========================================================

export async function savePendingPackingOrder(
  client: PoolClient,
  input: PendingPackingOrderInput,
): Promise<PendingPackingRecord> {
  const productionOrderId = requiredText(
    input.productionOrderId,
    "รหัสใบสั่งผลิต",
  );

  const documentNo = requiredText(
    input.documentNo,
    "เลขที่ใบสั่งผลิต",
  );

  const productionDate = validateDate(
    input.productionDate,
  );

  const codeNew = normalizeCode(input.codeNew);
  const codeOld = normalizeCode(input.codeOld);

  if (!codeNew && !codeOld) {
    throw new PendingPackingError(
      "กรุณาระบุรหัสสินค้า",
    );
  }

  const productName = requiredText(
    input.productName,
    "ชื่อสินค้า",
  );

  const unit = requiredText(
    input.unit,
    "หน่วยสินค้า",
  );

  const receivedQuantity = validateQuantity(
    input.receivedQuantity,
    "จำนวนรับเข้า",
    false,
  );

  await lockPendingPacking(client);

  const result =
    await client.query<PendingPackingRecord>(
      `
        INSERT INTO
          ${ORDER_TABLE} AS packing
        (
          production_order_id,
          document_no,
          production_date,
          code_new,
          code_old,
          product_name,
          unit,
          received_quantity
        )
        VALUES (
          $1,
          $2,
          $3::date,
          $4,
          $5,
          $6,
          $7,
          $8::numeric
        )
        ON CONFLICT (production_order_id)
        DO UPDATE SET
          document_no = EXCLUDED.document_no,
          production_date = EXCLUDED.production_date,

          code_new = COALESCE(
            EXCLUDED.code_new,
            packing.code_new
          ),

          code_old = EXCLUDED.code_old,
          product_name = EXCLUDED.product_name,
          unit = EXCLUDED.unit,

          received_quantity =
            EXCLUDED.received_quantity,

          updated_at = clock_timestamp()

        WHERE EXCLUDED.received_quantity >= (
          packing.used_for_production
          + packing.used_for_packaging
          + packing.other_issues
          + packing.transfer_kan_1
          + packing.transfer_kan_3
          + packing.transfer_ico
          + packing.transfer_bio
        )
        AND (
          (
            packing.code_old
              IS NOT DISTINCT FROM EXCLUDED.code_old
            AND packing.unit = EXCLUDED.unit
          )
          OR (
            packing.used_for_production
            + packing.used_for_packaging
            + packing.other_issues
            + packing.transfer_kan_1
            + packing.transfer_kan_3
            + packing.transfer_ico
            + packing.transfer_bio
          ) = 0
        )

        RETURNING ${RECORD_FIELDS}
      `,
      [
        productionOrderId,
        documentNo,
        productionDate,
        codeNew,
        codeOld,
        productName,
        unit,
        receivedQuantity,
      ],
    );

  const saved = result.rows[0];

  if (!saved) {
    throw new PendingPackingError(
      "ไม่สามารถแก้ไขใบสั่งผลิตได้ เนื่องจากมีการใช้สินค้าแล้ว หรือทำให้ Stock ติดลบ",
      409,
    );
  }

  return saved;
}

// =========================================================
// Update accumulated usage and transfers
// =========================================================

export async function updatePendingPackingUsage(
  client: PoolClient,
  input: PendingPackingUsageInput,
): Promise<PendingPackingRecord> {
  const productionOrderId = requiredText(
    input.productionOrderId,
    "รหัสใบสั่งผลิต",
  );

  const usedForProduction = validateQuantity(
    input.usedForProduction,
    "จำนวนใช้ในการผลิต",
  );

  const usedForPackaging = validateQuantity(
    input.usedForPackaging,
    "จำนวนใช้ในการบรรจุ",
  );

  const otherIssues = validateQuantity(
    input.otherIssues,
    "จำนวนจ่ายอื่น ๆ",
  );

  const transferKan1 = validateQuantity(
    input.transferKan1,
    "จำนวนโอน KAN 1",
  );

  const transferKan3 = validateQuantity(
    input.transferKan3,
    "จำนวนโอน KAN 3",
  );

  const transferIco = validateQuantity(
    input.transferIco,
    "จำนวนโอน ICO",
  );

  const transferBio = validateQuantity(
    input.transferBio,
    "จำนวนโอน BIO",
  );

  await lockPendingPacking(client);

  const existing = await readPendingPackingByOrder(
    client,
    productionOrderId,
  );

  if (!existing) {
    throw new PendingPackingError(
      "ไม่พบข้อมูลสินค้ารอบรรจุ",
      404,
    );
  }

  const result =
    await client.query<PendingPackingRecord>(
      `
        UPDATE
          ${ORDER_TABLE}
        SET
          used_for_production = $2::numeric,
          used_for_packaging = $3::numeric,
          other_issues = $4::numeric,

          transfer_kan_1 = $5::numeric,
          transfer_kan_3 = $6::numeric,
          transfer_ico = $7::numeric,
          transfer_bio = $8::numeric,

          updated_at = clock_timestamp()

        WHERE production_order_id = $1
          AND received_quantity >= (
            $2::numeric
            + $3::numeric
            + $4::numeric
            + $5::numeric
            + $6::numeric
            + $7::numeric
            + $8::numeric
          )

        RETURNING ${RECORD_FIELDS}
      `,
      [
        productionOrderId,
        usedForProduction,
        usedForPackaging,
        otherIssues,
        transferKan1,
        transferKan3,
        transferIco,
        transferBio,
      ],
    );

  const updated = result.rows[0];

  if (!updated) {
    throw new PendingPackingError(
      "ไม่สามารถบันทึกได้ เนื่องจาก Stock ไม่เพียงพอ",
      409,
    );
  }

  return updated;
}

// =========================================================
// Delete by production order
// =========================================================

export async function deletePendingPackingOrder(
  client: PoolClient,
  productionOrderId: string,
): Promise<number> {
  const orderId = requiredText(
    productionOrderId,
    "รหัสใบสั่งผลิต",
  );

  await lockPendingPacking(client);

  const existing = await readPendingPackingByOrder(
    client,
    orderId,
  );

  if (!existing) {
    return 0;
  }

  const result = await client.query(
    `
      DELETE FROM
        ${ORDER_TABLE}
      WHERE production_order_id = $1
        AND ${TOTAL_USAGE_SQL} = 0
      RETURNING id
    `,
    [orderId],
  );

  if (result.rows.length === 0) {
    throw new PendingPackingError(
      "ไม่สามารถลบใบสั่งผลิตได้ เนื่องจากมีการจ่ายหรือโอนสินค้าแล้ว",
      409,
    );
  }

  return result.rows.length;
}

// =========================================================
// Read all pending packing records
// =========================================================

export async function readPendingPackingRecords(
  client: PoolClient,
): Promise<PendingPackingRecord[]> {
  const result =
    await client.query<PendingPackingRecord>(
      `
        SELECT ${RECORD_FIELDS}
        FROM ${ORDER_TABLE}
        ORDER BY
          production_date DESC,
          document_no DESC,
          id
      `,
    );

  return result.rows;
}

// =========================================================
// Read current stock balance
// =========================================================

export async function readPendingPackingBalance(
  client: PoolClient,
  id: string,
  asOfDate?: string,
): Promise<string> {
  // The two-argument order API and the dated item ledger have different IDs.
  if (asOfDate !== undefined) return readItemBalance(client, id, asOfDate);
  const record = await readPendingPackingByOrder(client, id);

  return record?.closing_balance ?? "0";
}

// Finished goods use the original item ledger on the caller's scoped transaction.

export const PENDING_PACKING_MOVEMENT_TYPES = [
  "OPENING_BALANCE",
  "RECEIVED",
  "USED_FOR_PRODUCTION",
  "USED_FOR_PACKAGING",
  "OTHER_ISSUES",
  "TRANSFER_KAN_1",
  "TRANSFER_KAN_3",
  "TRANSFER_ICO",
  "TRANSFER_BIO",
] as const;

export type PendingPackingMovementType =
  (typeof PENDING_PACKING_MOVEMENT_TYPES)[number];

export type PendingPackingItem = {
  id: string;
  code_new: string | null;
  code_old: string | null;
  name: string;
  unit: string;
  is_active: boolean;
};

export type PendingPackingMovement = {
  id: string;
  item_id: string;
  movement_date: string;
  movement_type: PendingPackingMovementType;
  quantity: string;
  source_type: string;
  source_document_id: string;
  source_document_no: string | null;
  source_line_id: string;
  status: "CONFIRMED" | "CANCELLED";
  remark: string;
};

export type PendingPackingItemInput = {
  codeNew?: string | null;
  codeOld?: string | null;
  name: string;
  unit: string;
};

export type PendingPackingMovementInput = {
  item: PendingPackingItemInput;
  movementDate: string;
  movementType: PendingPackingMovementType;
  quantity: string;
  sourceType: string;
  sourceDocumentId: string;
  sourceDocumentNo?: string | null;
  sourceLineId: string;
  remark?: string;
  actorId: string;
};

function validateActorId(value: string): string {
  if (!/^[1-9]\d*$/.test(value)) {
    throw new PendingPackingError(
      "ไม่พบผู้ดำเนินการที่ถูกต้อง",
    );
  }

  return value;
}

async function ensurePendingPackingItem(
  client: PoolClient,
  input: PendingPackingItemInput,
): Promise<PendingPackingItem> {
  const codeNew = input.codeNew?.trim().toUpperCase() || null;
  const codeOld = input.codeOld?.trim().toUpperCase() || null;

  if (!codeNew && !codeOld) {
    throw new PendingPackingError("กรุณาระบุรหัสสินค้า");
  }

  const name = requiredText(input.name, "ชื่อสินค้า");
  const unit = requiredText(input.unit, "หน่วยสินค้า");

  // An order carries one product code. Historical orders may use either column.
  const existing = codeNew
    ? await client.query<PendingPackingItem>(
        `
          SELECT id, code_new, code_old, name, unit, is_active
          FROM ${ITEMS_TABLE}
          WHERE code_new = $1 OR code_old = $1
             OR ($2::text IS NOT NULL AND code_new IS NULL AND code_old = $2)
          FOR UPDATE
        `,
        [codeNew, codeOld],
      )
    : await client.query<PendingPackingItem>(
        `
          SELECT id, code_new, code_old, name, unit, is_active
          FROM ${ITEMS_TABLE}
          WHERE code_old = $1 OR code_new = $1
          FOR UPDATE
        `,
        [codeOld],
      );

  const item = existing.rows[0];
  if (existing.rows.length > 1 ||
      (item && codeNew && (item.code_new !== codeNew ||
        (codeOld && item.code_old && item.code_old !== codeOld)))) {
    throw new PendingPackingError("กรุณาตรวจสอบการจับคู่รหัสสินค้าเดิมกับคลังก่อนบันทึก", 409);
  }
  const displayCode = codeNew ?? codeOld!;

  if (item) {
    if (!item.is_active) {
      throw new PendingPackingError(
        `สินค้า ${displayCode} ถูกปิดใช้งาน`,
        409,
      );
    }

    if (item.unit !== unit) {
      throw new PendingPackingError(
        `สินค้า ${displayCode} ใช้หน่วย ${item.unit} ไม่ใช่ ${unit}`,
        409,
      );
    }

    return item;
  }

  const created = await client.query<PendingPackingItem>(
    `
      INSERT INTO ${ITEMS_TABLE}
      (
        code_new,
        code_old,
        name,
        unit
      )
      VALUES ($1, $2, $3, $4)
      RETURNING id, code_new, code_old, name, unit, is_active
    `,
    [codeNew, codeOld, name, unit],
  );

  return created.rows[0];
}


// =========================================================
// Movement history
// =========================================================

async function writePendingPackingHistory(
  client: PoolClient,
  movementId: string,
  action: "CREATE" | "UPDATE" | "CANCEL",
  before: PendingPackingMovement | null,
  after: PendingPackingMovement,
  actorId: string,
): Promise<void> {
  await client.query(
    `
      INSERT INTO
        ${HISTORY_TABLE}
      (
        movement_id,
        action,
        before_data,
        after_data,
        changed_by
      )
      VALUES (
        $1,
        $2,
        $3::jsonb,
        $4::jsonb,
        $5::bigint
      )
    `,
    [
      movementId,
      action,
      before ? JSON.stringify(before) : null,
      JSON.stringify(after),
      validateActorId(actorId),
    ],
  );
}

// =========================================================
// Validate running balance
// =========================================================

async function assertNonNegativeBalance(
  client: PoolClient,
  itemId: string,
): Promise<void> {
  const result = await client.query<{
    movement_date: string;
    balance: string;
  }>(
    `
      WITH daily_movements AS (
        SELECT
          movement_date,
          SUM(
            CASE
              WHEN movement_type IN (
                'OPENING_BALANCE',
                'RECEIVED'
              )
              THEN quantity
              ELSE -quantity
            END
          ) AS net_quantity
        FROM
          ${MOVEMENTS_TABLE}
        WHERE item_id = $1
          AND status = 'CONFIRMED'
        GROUP BY movement_date
      ),
      running_balances AS (
        SELECT
          movement_date,
          SUM(net_quantity) OVER (
            ORDER BY movement_date
            ROWS BETWEEN
              UNBOUNDED PRECEDING
              AND CURRENT ROW
          ) AS balance
        FROM daily_movements
      )
      SELECT
        movement_date::text AS movement_date,
        balance::text AS balance
      FROM running_balances
      WHERE balance < 0
      ORDER BY movement_date
      LIMIT 1
    `,
    [itemId],
  );

  const invalid = result.rows[0];

  if (invalid) {
    throw new PendingPackingError(
      `Stock ติดลบ ณ วันที่ ${invalid.movement_date} จำนวน ${invalid.balance}`,
      409,
    );
  }
}

// =========================================================
// Movement fields
// =========================================================

const MOVEMENT_FIELDS = `
  id,
  item_id,
  movement_date::text AS movement_date,
  movement_type,
  quantity::text AS quantity,
  source_type,
  source_document_id,
  source_document_no,
  source_line_id,
  status,
  remark
`;

// =========================================================
// Create or update movement
// =========================================================

export async function savePendingPackingMovement(
  client: PoolClient,
  input: PendingPackingMovementInput,
): Promise<PendingPackingMovement> {
  const movementDate = validateDate(
    input.movementDate,
  );

  if (
    !PENDING_PACKING_MOVEMENT_TYPES.includes(
      input.movementType,
    )
  ) {
    throw new PendingPackingError(
      "ประเภทการเคลื่อนไหวไม่ถูกต้อง",
    );
  }

  if (
    input.movementType === "OPENING_BALANCE" &&
    movementDate !== PENDING_PACKING_OPENING_DATE
  ) {
    throw new PendingPackingError(
      "ยอดเปิด Stock ต้องตรงกับวันเปิด Stock กลาง",
    );
  }

  const quantity = validateQuantity(
    input.quantity,
    "จำนวนสินค้า",
    input.movementType === "OPENING_BALANCE",
  );

  const actorId = validateActorId(input.actorId);

  const sourceType = requiredText(
    input.sourceType,
    "ประเภทเอกสาร",
  );

  const sourceDocumentId = requiredText(
    input.sourceDocumentId,
    "รหัสเอกสาร",
  );

  const sourceLineId = requiredText(
    input.sourceLineId,
    "รหัสรายการเอกสาร",
  );

  const documentNo =
    input.sourceDocumentNo?.trim() || null;

  const remark = input.remark?.trim() || "";

  await lockPendingPacking(client);

  const item = await ensurePendingPackingItem(
    client,
    input.item,
  );

  const existing =
    await client.query<PendingPackingMovement & { same_quantity: boolean }>(
      `
        SELECT ${MOVEMENT_FIELDS}, quantity = $5::numeric AS same_quantity
        FROM
          ${MOVEMENTS_TABLE}
        WHERE source_type = $1
          AND source_document_id = $2
          AND source_line_id = $3
          AND movement_type = $4
        FOR UPDATE
      `,
      [
        sourceType,
        sourceDocumentId,
        sourceLineId,
        input.movementType,
        quantity,
      ],
    );

  const found = existing.rows[0];
  if (found?.status === "CANCELLED") {
    throw new PendingPackingError("รายการนี้ถูกยกเลิกแล้ว", 409);
  }
  const { same_quantity: sameQuantity, ...movement } = found ?? {};
  const before = found ? (movement as PendingPackingMovement) : null;
  if (before && sameQuantity && before.item_id === item.id &&
      before.movement_date === movementDate && before.source_document_no === documentNo &&
      before.remark === remark) {
    return before;
  }

  const saved =
    await client.query<PendingPackingMovement>(
      `
        INSERT INTO
          ${MOVEMENTS_TABLE}
        (
          item_id,
          movement_date,
          movement_type,
          quantity,
          source_type,
          source_document_id,
          source_document_no,
          source_line_id,
          status,
          remark
        )
        VALUES (
          $1,
          $2::date,
          $3,
          $4::numeric,
          $5,
          $6,
          $7,
          $8,
          'CONFIRMED',
          $9
        )
        ON CONFLICT (
          source_type,
          source_document_id,
          source_line_id,
          movement_type
        )
        DO UPDATE SET
          item_id = EXCLUDED.item_id,
          movement_date = EXCLUDED.movement_date,
          quantity = EXCLUDED.quantity,
          source_document_no =
            EXCLUDED.source_document_no,
          status = 'CONFIRMED',
          remark = EXCLUDED.remark,
          updated_at = clock_timestamp()
        WHERE production_pending_packing_movements.status='CONFIRMED'
        RETURNING ${MOVEMENT_FIELDS}
      `,
      [
        item.id,
        movementDate,
        input.movementType,
        quantity,
        sourceType,
        sourceDocumentId,
        documentNo,
        sourceLineId,
        remark,
      ],
    );

  const after = saved.rows[0];
  if (!after) throw new PendingPackingError("รายการนี้ถูกยกเลิกแล้ว", 409);

  await assertNonNegativeBalance(
    client,
    item.id,
  );

  if (
    before &&
    before.item_id !== item.id
  ) {
    await assertNonNegativeBalance(
      client,
      before.item_id,
    );
  }

  await writePendingPackingHistory(
    client,
    after.id,
    before ? "UPDATE" : "CREATE",
    before,
    after,
    actorId,
  );

  return after;
}

// =========================================================
// Cancel source document
// =========================================================

export async function cancelPendingPackingSource(
  client: PoolClient,
  input: {
    sourceType: string;
    sourceDocumentId: string;
    actorId: string;
    keepLineIds?: readonly string[];
  },
): Promise<number> {
  const actorId = validateActorId(input.actorId);

  const sourceType = requiredText(
    input.sourceType,
    "ประเภทเอกสาร",
  );

  const sourceDocumentId = requiredText(
    input.sourceDocumentId,
    "รหัสเอกสาร",
  );

  await lockPendingPacking(client);

  const existing =
    await client.query<PendingPackingMovement>(
      `
        SELECT ${MOVEMENT_FIELDS}
        FROM
          ${MOVEMENTS_TABLE}
        WHERE source_type = $1
          AND source_document_id = $2
          AND status = 'CONFIRMED'
          AND NOT (source_line_id = ANY($3::text[]))
        ORDER BY id
        FOR UPDATE
      `,
      [sourceType, sourceDocumentId, input.keepLineIds ?? []],
    );

  const affectedItems = new Set<string>();

  for (const before of existing.rows) {
    const updated =
      await client.query<PendingPackingMovement>(
        `
          UPDATE
            ${MOVEMENTS_TABLE}
          SET
            status = 'CANCELLED',
            updated_at = clock_timestamp()
          WHERE id = $1
          RETURNING ${MOVEMENT_FIELDS}
        `,
        [before.id],
      );

    const after = updated.rows[0];

    affectedItems.add(before.item_id);

    await writePendingPackingHistory(
      client,
      before.id,
      "CANCEL",
      before,
      after,
      actorId,
    );
  }

  for (const itemId of affectedItems) {
    await assertNonNegativeBalance(
      client,
      itemId,
    );
  }

  return existing.rows.length;
}

// =========================================================
// Read item master
// =========================================================

export async function readPendingPackingItems(
  client: PoolClient,
): Promise<PendingPackingItem[]> {
  const result =
    await client.query<PendingPackingItem>(
      `
        SELECT
          id,
          code_new,
          code_old,
          name,
          unit,
          is_active
        FROM
          ${ITEMS_TABLE}
        ORDER BY COALESCE(code_new, code_old), code_old
      `,
    );

  return result.rows;
}

// =========================================================
// Read stock balance
// =========================================================

async function readItemBalance(
  client: PoolClient,
  itemId: string,
  asOfDate: string,
): Promise<string> {
  const date = validateDate(asOfDate);

  const result = await client.query<{
    balance: string;
  }>(
    `
      SELECT
        COALESCE(
          SUM(
            CASE
              WHEN movement_type IN (
                'OPENING_BALANCE',
                'RECEIVED'
              )
              THEN quantity
              ELSE -quantity
            END
          ),
          0
        )::text AS balance
      FROM
        ${MOVEMENTS_TABLE}
      WHERE item_id = $1
        AND status = 'CONFIRMED'
        AND movement_date <= $2::date
    `,
    [itemId, date],
  );

  return result.rows[0].balance;
}
