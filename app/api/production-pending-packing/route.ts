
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
  readPendingPackingRecords,
  updatePendingPackingUsage,
  type PendingPackingUsageInput,
} from "@/src/server/production-pending-packing.ts";

const moduleKey = "production_pending_packing";

const MAX_WRITE_BYTES = 512_000;

const headers = {
  "Cache-Control": "no-store",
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

  const date = new Date(
    `${value}T00:00:00.000Z`,
  );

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
      message:
        "ไม่สามารถดำเนินการกับข้อมูลสินค้ารอบรรจุได้",
    },
    {
      status: 503,
      headers,
    },
  );
}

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

function readProductionOrderId(
  value: unknown,
): string {
  const id = readRequiredText(
    value,
    "รหัสใบสั่งผลิต",
    36,
  );

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      id,
    )
  ) {
    throw new PendingPackingError(
      "รหัสใบสั่งผลิตไม่ถูกต้อง",
    );
  }

  return id.toLowerCase();
}

function readQuantity(
  value: unknown,
  label: string,
): string {
  const quantity = readRequiredText(
    value,
    label,
    100,
  );

  if (!/^\d+(?:\.\d+)?$/.test(quantity)) {
    throw new PendingPackingError(
      `${label}ต้องเป็นตัวเลขที่ไม่ติดลบ`,
    );
  }

  return quantity;
}

// =========================================================
// Read accumulated usage input
// =========================================================

function readUsageInput(
  body: Record<string, unknown>,
): PendingPackingUsageInput {
  const allowedFields = new Set([
    "production_order_id",
    "used_for_production",
    "used_for_packaging",
    "other_issues",
    "transfer_kan_1",
    "transfer_kan_3",
    "transfer_ico",
    "transfer_bio",
  ]);

  for (const field of Object.keys(body)) {
    if (!allowedFields.has(field)) {
      throw new PendingPackingError(
        "พบข้อมูลที่ไม่อนุญาตให้แก้ไข",
        400,
      );
    }
  }

  return {
    productionOrderId: readProductionOrderId(
      body.production_order_id,
    ),

    usedForProduction: readQuantity(
      body.used_for_production,
      "จำนวนใช้ในการผลิต",
    ),

    usedForPackaging: readQuantity(
      body.used_for_packaging,
      "จำนวนใช้ในการบรรจุ",
    ),

    otherIssues: readQuantity(
      body.other_issues,
      "จำนวนจ่ายอื่น ๆ",
    ),

    transferKan1: readQuantity(
      body.transfer_kan_1,
      "จำนวนโอน KAN 1",
    ),

    transferKan3: readQuantity(
      body.transfer_kan_3,
      "จำนวนโอน KAN 3",
    ),

    transferIco: readQuantity(
      body.transfer_ico,
      "จำนวนโอน ICO",
    ),

    transferBio: readQuantity(
      body.transfer_bio,
      "จำนวนโอน BIO",
    ),
  };
}

// =========================================================
// Secure write request
// =========================================================

async function readWriteRequest(
  request: NextRequest,
): Promise<Record<string, unknown>> {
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

  await authorize();

  const text = await request.text();

  if (
    Buffer.byteLength(text, "utf8") >
    MAX_WRITE_BYTES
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

  return readObject(parsed);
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
      const allRecords =
        await readPendingPackingRecords(client);

      const records = allRecords.filter(
        (record) =>
          record.production_date >=
            PENDING_PACKING_OPENING_DATE &&
          record.production_date >= startDate &&
          record.production_date <= endDate,
      );

      return NextResponse.json(
        {
          ok: true,

          opening_date:
            PENDING_PACKING_OPENING_DATE,

          period: {
            start_date: startDate,
            end_date: endDate,
          },

          records,

          count: records.length,
        },
        {
          headers,
        },
      );
    } finally {
      client.release();
    }
  } catch (error) {
    return errorResponse(error);
  }
}

// =========================================================
// PATCH: Update accumulated usage
// =========================================================

export async function PATCH(
  request: NextRequest,
) {
  try {
    const body = await readWriteRequest(request);

    const input = readUsageInput(body);

    const record =
      await withPendingPackingTransaction(
        async (client) => {
          return updatePendingPackingUsage(
            client,
            input,
          );
        },
      );

    return NextResponse.json(
      {
        ok: true,
        message: "บันทึกข้อมูลสินค้ารอบรรจุสำเร็จ",
        record,
      },
      {
        headers,
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

// =========================================================
// POST: Not allowed
// =========================================================

export async function POST() {
  try {
    await authorize();

    return NextResponse.json(
      {
        ok: false,
        message:
          "กรุณาสร้างยอดรับเข้าผ่านหน้าใบสั่งผลิตเท่านั้น",
      },
      {
        status: 405,
        headers: {
          ...headers,
          Allow: "GET, PATCH",
        },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

// =========================================================
// DELETE: Not allowed
// =========================================================

export async function DELETE() {
  try {
    await authorize();

    return NextResponse.json(
      {
        ok: false,
        message:
          "กรุณาลบรายการผ่านหน้าใบสั่งผลิตเท่านั้น",
      },
      {
        status: 405,
        headers: {
          ...headers,
          Allow: "GET, PATCH",
        },
      },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
