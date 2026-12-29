import "server-only";

import type { PoolClient } from "pg";

export const PENDING_PACKING_OPENING_DATE = "2026-01-01";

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

function validateDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new PendingPackingError(
      "รูปแบบวันที่ไม่ถูกต้อง",
    );
  }

  const date = new Date(`${value}T00:00:00.000Z`);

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
  movementType: PendingPackingMovementType,
): string {
  const quantity = value.trim();

  if (!/^\d+(?:\.\d+)?$/.test(quantity)) {
    throw new PendingPackingError(
      "จำนวนสินค้าต้องเป็นตัวเลขที่ไม่ติดลบ",
    );
  }

  const isZero = !/[1-9]/.test(quantity);

  if (
    isZero &&
    movementType !== "OPENING_BALANCE"
  ) {
    throw new PendingPackingError(
      "จำนวนสินค้าต้องมากกว่า 0",
    );
  }

  return quantity;
}

function validateActorId(value: string): string {
  if (!/^[1-9]\d*$/.test(value)) {
    throw new PendingPackingError(
      "ไม่พบผู้ดำเนินการที่ถูกต้อง",
    );
  }

  return value;
}

// =========================================================
// Transaction lock
// =========================================================

// ฟังก์ชันที่เขียนข้อมูลต้องถูกเรียกภายใน Transaction
// ใช้ Lock กลางเพื่อป้องกันการคำนวณ Stock พร้อมกัน

export async function lockPendingPacking(
  client: PoolClient,
): Promise<void> {
  // Acquire the original writer lock first during a mixed-revision rollout.
  await client.query("SELECT pg_catalog.pg_advisory_xact_lock(20261203, 35)");
  await client.query(
    "SELECT pg_advisory_xact_lock($1, $2)",
    [20261203, 41],
  );
}

// =========================================================
// Item master
// =========================================================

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
          FROM foliar_fertilizer.production_pending_packing_items
          WHERE code_new = $1 OR code_old = $1
             OR ($2::text IS NOT NULL AND code_new IS NULL AND code_old = $2)
          FOR UPDATE
        `,
        [codeNew, codeOld],
      )
    : await client.query<PendingPackingItem>(
        `
          SELECT id, code_new, code_old, name, unit, is_active
          FROM foliar_fertilizer.production_pending_packing_items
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
      INSERT INTO foliar_fertilizer.production_pending_packing_items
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
        foliar_fertilizer.production_pending_packing_history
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
          foliar_fertilizer.production_pending_packing_movements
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
    input.movementType,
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
          foliar_fertilizer.production_pending_packing_movements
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
          foliar_fertilizer.production_pending_packing_movements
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
    /** Lines the caller has just written for this document and wants to keep. */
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
          foliar_fertilizer.production_pending_packing_movements
        WHERE source_type = $1
          AND source_document_id = $2
          AND status = 'CONFIRMED'
          AND NOT (source_line_id = ANY($3::text[]))
        ORDER BY id
        FOR UPDATE
      `,
      [sourceType, sourceDocumentId, [...(input.keepLineIds ?? [])]],
    );

  const affectedItems = new Set<string>();

  for (const before of existing.rows) {
    const updated =
      await client.query<PendingPackingMovement>(
        `
          UPDATE
            foliar_fertilizer.production_pending_packing_movements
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
          foliar_fertilizer.production_pending_packing_items
        ORDER BY COALESCE(code_new, code_old), code_old
      `,
    );

  return result.rows;
}

// =========================================================
// Read stock balance
// =========================================================

export async function readPendingPackingBalance(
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
        foliar_fertilizer.production_pending_packing_movements
      WHERE item_id = $1
        AND status = 'CONFIRMED'
        AND movement_date <= $2::date
    `,
    [itemId, date],
  );

  return result.rows[0].balance;
}