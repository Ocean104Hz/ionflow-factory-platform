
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
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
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

async function lockPendingPacking(
  client: PoolClient,
): Promise<void> {
  await client.query(
    "SELECT pg_advisory_xact_lock($1, $2)",
    [20261203, 35],
  );
}

// =========================================================
// SQL fields
// =========================================================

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
        FROM foliar_fertilizer.production_pending_packing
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
          foliar_fertilizer.production_pending_packing AS packing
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
          foliar_fertilizer.production_pending_packing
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
        foliar_fertilizer.production_pending_packing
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
        FROM foliar_fertilizer.production_pending_packing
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
  productionOrderId: string,
): Promise<string> {
  const record = await readPendingPackingByOrder(
    client,
    productionOrderId,
  );

  return record?.closing_balance ?? "0";
}
