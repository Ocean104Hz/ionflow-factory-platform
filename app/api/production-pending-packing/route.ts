import { NextResponse, type NextRequest } from "next/server";
import type { PoolClient } from "pg";

import {
  FactoryAuthError,
  requireFactoryModule,
} from "@/src/server/auth/auth-service.ts";

import {
  assertCsrf,
  assertTrustedAuthRequest,
  authErrorResponse,
} from "@/src/server/auth/auth-http.ts";

import {
  readCurrentFactoryUser,
} from "@/src/server/auth/server-auth.ts";

import {
  getFactoryDatabasePool,
} from "@/src/server/auth/access-repository.ts";

import {
  PendingPackingError,
  PENDING_PACKING_OPENING_DATE,
  PENDING_PACKING_MOVEMENT_TYPES,
  readPendingPackingItems,
  savePendingPackingMovement,
  cancelPendingPackingSource,
  type PendingPackingMovement,
  type PendingPackingMovementType,
} from "@/src/server/production-pending-packing.ts";

const moduleKey = "production_pending_packing";

const headers = {
  "Cache-Control": "no-store",
};

type PendingPackingReportMovement = {
  item_id: string;
  movement_date: string;
  movement_type: PendingPackingMovementType;
  quantity: string;
};

type PendingPackingOpeningBalance = {
  item_id: string;
  opening_balance: string;
};

// =========================================================
// Authorization
// =========================================================

async function authorize() {
  const user = await readCurrentFactoryUser();

  if (!user) {
    throw new FactoryAuthError(
      "INVALID_CREDENTIALS",
      401,
    );
  }

  requireFactoryModule(user, moduleKey);

  return user;
}

// =========================================================
// Date validation
// =========================================================

function readDate(
  value: string | null,
  label: string,
): string {
  if (
    !value ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    throw new PendingPackingError(
      `กรุณาระบุ${label}ให้ถูกต้อง`,
    );
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new PendingPackingError(
      `${label}ไม่ถูกต้อง`,
    );
  }

  return value;
}

// =========================================================
// Error response
// =========================================================

function errorResponse(error: unknown) {
  if (
    error instanceof FactoryAuthError &&
    error.status < 500
  ) {
    return authErrorResponse(error);
  }

  if (error instanceof PendingPackingError) {
    return NextResponse.json(
      {
        ok: false,
        message: error.message,
      },
      {
        status: error.status,
        headers,
      },
    );
  }

  return NextResponse.json(
    {
      ok: false,
      message: "ไม่สามารถโหลดข้อมูลสินค้ารอบรรจุได้",
    },
    {
      status: 503,
      headers,
    },
  );
}

// =========================================================
// GET: Read production pending packing
// =========================================================

export async function GET(request: NextRequest) {
  try {
    await authorize();

    const params = request.nextUrl.searchParams;

    const startDate = readDate(
      params.get("start_date"),
      "วันที่เริ่มต้น",
    );

    const endDate = readDate(
      params.get("end_date"),
      "วันที่สิ้นสุด",
    );

    if (startDate > endDate) {
      throw new PendingPackingError(
        "วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด",
      );
    }

    const duration =
      Date.parse(`${endDate}T00:00:00.000Z`) -
      Date.parse(`${startDate}T00:00:00.000Z`);

    if (duration > 365 * 86_400_000) {
      throw new PendingPackingError(
        "สามารถเรียกดูข้อมูลได้ครั้งละไม่เกิน 1 ปี",
      );
    }

    const client =
      await getFactoryDatabasePool().connect();

    try {
      await client.query(
        "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
      );

      const items =
        await readPendingPackingItems(client);

      // ยอดยกมาก่อนวันที่เริ่มต้น
      // รวมยอดเปิดระบบที่ตรงกับวันเริ่มต้นด้วย

      const openingBalances =
        await client.query<PendingPackingOpeningBalance>(
          `
            SELECT
              item_id,
              SUM(
                CASE
                  WHEN movement_type IN (
                    'OPENING_BALANCE',
                    'RECEIVED'
                  )
                  THEN quantity
                  ELSE -quantity
                END
              )::text AS opening_balance
            FROM
              foliar_fertilizer.production_pending_packing_movements
            WHERE status = 'CONFIRMED'
              AND movement_date >= $2::date
              AND (
                movement_date < $1::date
                OR (
                  movement_date = $1::date
                  AND movement_type = 'OPENING_BALANCE'
                )
              )
            GROUP BY item_id
            ORDER BY item_id
          `,
          [
            startDate,
            PENDING_PACKING_OPENING_DATE,
          ],
        );

      // รายการรับ-จ่ายภายในช่วงวันที่เลือก
      // รวมยอดตามสินค้า วันที่ และประเภท

      const movements =
        await client.query<PendingPackingReportMovement>(
          `
            SELECT
              item_id,
              movement_date::text AS movement_date,
              movement_type,
              SUM(quantity)::text AS quantity
            FROM
              foliar_fertilizer.production_pending_packing_movements
            WHERE status = 'CONFIRMED'
              AND movement_date >= $1::date
              AND movement_date <= $2::date
              AND movement_date >= $3::date
              AND movement_type <> 'OPENING_BALANCE'
            GROUP BY
              item_id,
              movement_date,
              movement_type
            ORDER BY
              item_id,
              movement_date,
              movement_type
          `,
          [
            startDate,
            endDate,
            PENDING_PACKING_OPENING_DATE,
          ],
        );

      await client.query("COMMIT");

      return NextResponse.json(
        {
          ok: true,
          opening_date: PENDING_PACKING_OPENING_DATE,
          period: {
            start_date: startDate,
            end_date: endDate,
          },
          items,
          opening_balances: openingBalances.rows,
          movements: movements.rows,
        },
        {
          headers,
        },
      );
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    return errorResponse(error);
  }
}


// =========================================================
// Manual movement configuration
// =========================================================

const MANUAL_SOURCE_TYPE = "MANUAL";
const MAX_BATCH_MOVEMENTS = 218;
const MAX_WRITE_BYTES = 512_000;

const MANUAL_MOVEMENT_TYPES =
  PENDING_PACKING_MOVEMENT_TYPES.filter(
    (type) => type !== "RECEIVED",
  );

type ManualMovementInput = {
  documentId: string;
  codeNew: string;
  codeOld: string | null;
  name: string;
  unit: string;
  movementDate: string;
  movementType: PendingPackingMovementType;
  quantity: string;
  remark: string;
};

// =========================================================
// Request validation
// =========================================================

function readObject(
  value: unknown,
): Record<string, unknown> {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new PendingPackingError(
      "รูปแบบข้อมูลไม่ถูกต้อง",
    );
  }

  return value as Record<string, unknown>;
}

function readRequiredText(
  value: unknown,
  label: string,
  maxLength = 255,
): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > maxLength
  ) {
    throw new PendingPackingError(
      `กรุณาระบุ${label}ให้ถูกต้อง`,
    );
  }

  return value.trim();
}

function readOptionalText(
  value: unknown,
  label: string,
  maxLength = 255,
): string {
  if (value === undefined || value === null) {
    return "";
  }

  if (
    typeof value !== "string" ||
    value.trim().length > maxLength
  ) {
    throw new PendingPackingError(
      `${label}ไม่ถูกต้อง`,
    );
  }

  return value.trim();
}

function readDocumentId(value: unknown): string {
  const id = readRequiredText(
    value,
    "รหัสเอกสาร",
    36,
  );

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  ) {
    throw new PendingPackingError(
      "รหัสเอกสารไม่ถูกต้อง",
    );
  }

  return id.toLowerCase();
}

function readManualMovementType(
  value: unknown,
): PendingPackingMovementType {
  const movementType = MANUAL_MOVEMENT_TYPES.find(
    (type) => type === value,
  );

  if (!movementType) {
    throw new PendingPackingError(
      "ไม่อนุญาตให้บันทึกยอดรับเข้าด้วยตนเอง หรือประเภทการเคลื่อนไหวไม่ถูกต้อง",
      400,
    );
  }

  return movementType;
}

function readManualMovementInput(
  body: Record<string, unknown>,
): ManualMovementInput {
  const quantity = readRequiredText(
    body.quantity,
    "จำนวนสินค้า",
    100,
  );

  if (!/^\d+(?:\.\d+)?$/.test(quantity)) {
    throw new PendingPackingError(
      "จำนวนสินค้าต้องเป็นตัวเลขที่ไม่ติดลบ",
    );
  }

  return {
    documentId: readDocumentId(
      body.document_id,
    ),

    codeNew: readRequiredText(
      body.code_new,
      "รหัสสินค้า",
    ).toUpperCase(),

    codeOld:
      readOptionalText(
        body.code_old,
        "รหัสสินค้าเดิม",
      ) || null,

    name: readRequiredText(
      body.name,
      "ชื่อสินค้า",
    ),

    unit: readRequiredText(
      body.unit,
      "หน่วยสินค้า",
      100,
    ),

    movementDate: readDate(
      typeof body.movement_date === "string"
        ? body.movement_date
        : null,
      "วันที่เคลื่อนไหว",
    ),

    movementType: readManualMovementType(
      body.movement_type,
    ),

    quantity,

    remark: readOptionalText(
      body.remark,
      "หมายเหตุ",
      2000,
    ),
  };
}

// =========================================================
// Secure write request
// =========================================================

async function readWriteRequest(
  request: NextRequest,
) {
  try {
    assertTrustedAuthRequest(
      request,
      MAX_WRITE_BYTES,
    );

    assertCsrf(request);
  } catch {
    throw new PendingPackingError(
      "คำขอไม่ผ่านการตรวจสอบความปลอดภัย",
      403,
    );
  }

  const user = await authorize();

  const text = await request.text();

  if (
    Buffer.byteLength(text, "utf8") > MAX_WRITE_BYTES
  ) {
    throw new PendingPackingError(
      "ข้อมูลที่ส่งมามีขนาดใหญ่เกินกำหนด",
      413,
    );
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    throw new PendingPackingError(
      "รูปแบบ JSON ไม่ถูกต้อง",
    );
  }

  return {
    user,
    body: readObject(parsed),
  };
}

// =========================================================
// Write transaction
// =========================================================

async function withPendingPackingTransaction<T>(
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client =
    await getFactoryDatabasePool().connect();

  try {
    await client.query(
      "BEGIN ISOLATION LEVEL READ COMMITTED",
    );

    await client.query(
      "SELECT pg_advisory_xact_lock($1, $2)",
      [20261203, 41],
    );

    const result = await operation(client);

    await client.query("COMMIT");

    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// =========================================================
// Find manual movement
// =========================================================

async function findManualMovement(
  client: PoolClient,
  documentId: string,
): Promise<PendingPackingMovement | null> {
  const result =
    await client.query<PendingPackingMovement>(
      `
        SELECT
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
        FROM
          foliar_fertilizer.production_pending_packing_movements
        WHERE source_type = $1
          AND source_document_id = $2
        FOR UPDATE
      `,
      [
        MANUAL_SOURCE_TYPE,
        documentId,
      ],
    );

  if (result.rows.length > 1) {
    throw new PendingPackingError(
      "พบรายการเอกสารซ้ำ กรุณาติดต่อผู้ดูแลระบบ",
      409,
    );
  }

  return result.rows[0] ?? null;
}

// =========================================================
// Save manual movement
// =========================================================

async function saveManualMovement(
  client: PoolClient,
  input: ManualMovementInput,
  actorId: string,
): Promise<PendingPackingMovement> {
  return savePendingPackingMovement(
    client,
    {
      item: {
        codeNew: input.codeNew,
        codeOld: input.codeOld,
        name: input.name,
        unit: input.unit,
      },

      movementDate: input.movementDate,

      movementType: input.movementType,

      quantity: input.quantity,

      sourceType: MANUAL_SOURCE_TYPE,

      sourceDocumentId: input.documentId,

      sourceLineId: "1",

      remark: input.remark,

      actorId,
    },
  );
}

// =========================================================
// POST: Create manual movement
// =========================================================

function readCreateMovements(
  body: Record<string, unknown>,
): ManualMovementInput[] {
  if (!("movements" in body)) {
    return [readManualMovementInput(body)];
  }

  if (
    !Array.isArray(body.movements) ||
    body.movements.length === 0 ||
    body.movements.length > MAX_BATCH_MOVEMENTS
  ) {
    throw new PendingPackingError(
      `กรุณาระบุรายการตั้งแต่ 1 ถึง ${MAX_BATCH_MOVEMENTS} รายการ`,
    );
  }

  const inputs = body.movements.map((entry: unknown) =>
    readManualMovementInput(readObject(entry)),
  );
  const documentIds = new Set<string>();

  for (const input of inputs) {
    if (documentIds.has(input.documentId)) {
      throw new PendingPackingError(
        "พบรหัสเอกสารซ้ำในชุดรายการ",
        409,
      );
    }
    documentIds.add(input.documentId);
  }

  return inputs;
}

async function createManualMovement(
  client: PoolClient,
  input: ManualMovementInput,
  actorId: string,
): Promise<PendingPackingMovement> {
    const existing =
      await findManualMovement(
        client,
        input.documentId,
      );

    if (existing) {
      throw new PendingPackingError(
        "รหัสเอกสารนี้ถูกใช้งานแล้ว",
        409,
      );
    }

    if (
      input.movementType ===
      "OPENING_BALANCE"
    ) {
      const opening =
        await client.query(
          `
            SELECT m.id
            FROM
              foliar_fertilizer.production_pending_packing_movements m
            JOIN
              foliar_fertilizer.production_pending_packing_items i
              ON i.id = m.item_id
            WHERE i.code_new = $1
              AND m.movement_type = 'OPENING_BALANCE'
              AND m.status = 'CONFIRMED'
            LIMIT 1
          `,
          [input.codeNew],
        );

      if (opening.rows.length > 0) {
        throw new PendingPackingError(
          "สินค้านี้มียอดเปิด Stock อยู่แล้ว",
          409,
        );
      }
    }

    return saveManualMovement(
      client,
      input,
      actorId,
    );
}

export async function POST(request: NextRequest) {
  try {
    const { user, body } = await readWriteRequest(request);
    const inputs = readCreateMovements(body);

    const movements = await withPendingPackingTransaction(
      async (client) => {
        const saved: PendingPackingMovement[] = [];

        // Apply opening balances before any outgoing movements.
        // Preserve the original request order in the response.
        const ordered = inputs
          .map((input, index) => ({ input, index }))
          .sort((a, b) => {
            const priority = (input: ManualMovementInput) =>
              input.movementType === "OPENING_BALANCE" ? 0 : 1;
            return priority(a.input) - priority(b.input);
          });

        for (const { input, index } of ordered) {
          saved[index] = await createManualMovement(
            client,
            input,
            user.id,
          );
        }

        return saved;
      },
    );

    return NextResponse.json(
      {
        ok: true,
        message: "สร้างรายการสำเร็จ",
        ...("movements" in body
          ? { movements, count: movements.length }
          : { movement: movements[0] }),
      },
      { status: 201, headers },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

// =========================================================
// PATCH: Update manual movement
// =========================================================

export async function PATCH(
  request: NextRequest,
) {
  try {
    const { user, body } =
      await readWriteRequest(request);

    const input =
      readManualMovementInput(body);

    const movement =
      await withPendingPackingTransaction(
        async (client) => {
          const existing =
            await findManualMovement(
              client,
              input.documentId,
            );

          if (
            !existing ||
            existing.status !== "CONFIRMED"
          ) {
            throw new PendingPackingError(
              "ไม่พบรายการที่สามารถแก้ไขได้",
              404,
            );
          }

          if (
            existing.movement_type === "RECEIVED" ||
            existing.movement_type !== input.movementType
          ) {
            throw new PendingPackingError(
              "ไม่อนุญาตให้เปลี่ยนประเภทการเคลื่อนไหว",
              409,
            );
          }

          const item =
            await client.query<{
              code_new: string;
            }>(
              `
                SELECT code_new
                FROM
                  foliar_fertilizer.production_pending_packing_items
                WHERE id = $1
              `,
              [existing.item_id],
            );

          if (
            item.rows[0]?.code_new !== input.codeNew
          ) {
            throw new PendingPackingError(
              "ไม่อนุญาตให้เปลี่ยนรหัสสินค้าในรายการเดิม",
              409,
            );
          }

          return saveManualMovement(
            client,
            input,
            user.id,
          );
        },
      );

    return NextResponse.json(
      {
        ok: true,
        message: "แก้ไขรายการสำเร็จ",
        movement,
      },
      { headers },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

// =========================================================
// DELETE: Cancel manual movement
// =========================================================

export async function DELETE(
  request: NextRequest,
) {
  try {
    const { user, body } =
      await readWriteRequest(request);

    const documentId = readDocumentId(
      body.document_id,
    );

    const cancelled =
      await withPendingPackingTransaction(
        async (client) => {
          const existing =
            await findManualMovement(
              client,
              documentId,
            );

          if (
            !existing ||
            existing.status !== "CONFIRMED"
          ) {
            throw new PendingPackingError(
              "ไม่พบรายการที่สามารถยกเลิกได้",
              404,
            );
          }

          if (
            existing.movement_type === "RECEIVED"
          ) {
            throw new PendingPackingError(
              "ไม่อนุญาตให้ยกเลิกยอดรับเข้าด้วยตนเอง",
              403,
            );
          }

          return cancelPendingPackingSource(
            client,
            {
              sourceType: MANUAL_SOURCE_TYPE,

              sourceDocumentId: documentId,

              actorId: user.id,
            },
          );
        },
      );

    return NextResponse.json(
      {
        ok: true,
        message: "ยกเลิกรายการสำเร็จ",
        cancelled,
      },
      { headers },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
