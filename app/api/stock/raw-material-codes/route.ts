import { businessContext } from "@/src/server/factory-runtime/business-context";
import { createHash } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import {
  FactoryAuthError,
  requireFactoryModule,
  type AuthenticatedFactoryUser,
} from "@/src/server/auth/auth-service.ts";

import {
  assertCsrf,
  assertTrustedAuthRequest,
  authErrorResponse,
} from "@/src/server/auth/auth-http.ts";

import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";
import { BackendError } from "@/src/server/database/config.ts";

import {
  STOCK_RAW_MATERIAL_CODES_FIELDS,
  blankStockRawMaterialCodeImportSummary,
  isStockRawMaterialCode,
  isStockRawMaterialCodeInput,
  isStockRawMaterialCodeText,
  resolveStockRawMaterialCodeImportAction,
  sameStockRawMaterialCode,
  type StockRawMaterialCode,
  type StockRawMaterialCodeInput,
  type StockRawMaterialCodeImportPlanEntry,
  type StockRawMaterialCodeImportPreview,
} from "@/src/features/stock_raw_material_codes/stock_raw_material_codes_domain";

import {
  withStockWriteTransaction,
  type StockWriteQueries,
} from "../_lib/stock-write-database.ts";

import {
  StockRawMaterialCodesExcelError,
  parseStockRawMaterialCodesExcel,
  type StockRawMaterialCodesExcelImport,
} from "../_lib/stock-raw-material-codes-import-parser";

/* ---------------- Constants ---------------- */

const moduleKey = "stock_raw_material_codes";

// Temporary development-only exception. Remove once the module is registered.
const skipPermissionCheck = process.env.NODE_ENV === "development";

const headers = {
  "Cache-Control": "no-store",
};

const maxBodyBytes = 64 * 1024;
const maxImportBytes = 4 * 1024 * 1024;
const maxFileNameLength = 255;

const previewVersion = "stock-raw-material-codes-v1";

const tableName = "foliar_fertilizer.m_stock_raw_material_codes";

const selectColumns = `
  code,
  name,
  category_code,
  category_name,
  is_active,
  to_char(
    created_at AT TIME ZONE 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
  ) AS created_at,
  to_char(
    updated_at AT TIME ZONE 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
  ) AS updated_at
`;

/* ---------------- Errors ---------------- */

class RawMaterialCodeError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "RawMaterialCodeError";
  }
}

function invalid(): never {
  throw new FactoryAuthError("INVALID_REQUEST", 400);
}

function invalidStored(): never {
  throw new Error("STOCK_RAW_MATERIAL_CODES_INVALID_STATE");
}

/* ---------------- Authentication ---------------- */

async function authorize(): Promise<AuthenticatedFactoryUser> {
  const user = await readCurrentFactoryUser();

  if (!user) {
    throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  }

  if (businessContext() || !skipPermissionCheck) {
    requireFactoryModule(user, moduleKey);
  }

  return user;
}

/* ---------------- Common validation ---------------- */

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return invalid();
  }

  return value as Record<string, unknown>;
}

function onlyFields(
  value: Record<string, unknown>,
  fields: readonly string[],
): void {
  if (Object.keys(value).some((key) => !fields.includes(key))) {
    return invalid();
  }
}

function isMaterialCode(value: unknown): value is string {
  return typeof value === "string" && /^RM-\d+$/.test(value);
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function readMaterialInput(value: unknown): StockRawMaterialCodeInput {
  const input = record(value);

  onlyFields(input, STOCK_RAW_MATERIAL_CODES_FIELDS);

  if (!isStockRawMaterialCodeInput(input) || !isMaterialCode(input.code)) {
    return invalid();
  }

  return {
    code: input.code,
    name: input.name,
    category_code: input.category_code,
    category_name: input.category_name,
  };
}

function readStoredMaterial(value: unknown): StockRawMaterialCode {
  if (!isStockRawMaterialCode(value)) {
    return invalidStored();
  }

  return {
    code: value.code,
    name: value.name,
    category_code: value.category_code,
    category_name: value.category_name,
    is_active: value.is_active,
    created_at: value.created_at,
    updated_at: value.updated_at,
  };
}

/* ---------------- Request body ---------------- */

async function readRequestBytes(
  request: NextRequest,
  maxBytes: number,
): Promise<Uint8Array> {
  if (!request.body) {
    return invalid();
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];

  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      size += value.byteLength;

      if (size > maxBytes) {
        throw new RawMaterialCodeError(
          "REQUEST_TOO_LARGE",
          "ขนาดข้อมูลเกินขอบเขตที่ระบบรองรับ",
          413,
        );
      }

      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);

    throw error;
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);

  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
}

async function readJsonBody(request: NextRequest): Promise<unknown> {
  const contentType = request.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();

  if (contentType !== "application/json") {
    return invalid();
  }

  const bytes = await readRequestBytes(request, maxBodyBytes);

  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });

    return JSON.parse(decoder.decode(bytes)) as unknown;
  } catch {
    return invalid();
  }
}

/* ---------------- Database locking ---------------- */

async function lockMaterialCodes(db: StockWriteQueries): Promise<void> {
  // Serialize all writes to this master table.
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1::text), 0)", [
    moduleKey,
  ]);
}

/* ---------------- Database queries ---------------- */

async function readMaterials(
  db: StockWriteQueries,
): Promise<StockRawMaterialCode[]> {
  const rows = await db.query(
    `SELECT ${selectColumns}
     FROM ${tableName}
     ORDER BY category_code, code`,
  );

  return rows.map(readStoredMaterial);
}

async function findMaterial(
  db: StockWriteQueries,
  code: string,
  lock = false,
): Promise<StockRawMaterialCode | null> {
  const rows = await db.query(
    `SELECT ${selectColumns}
     FROM ${tableName}
     WHERE code = $1
     ${lock ? "FOR UPDATE" : ""}`,
    [code],
  );

  if (rows.length === 0) {
    return null;
  }

  if (rows.length !== 1) {
    return invalidStored();
  }

  return readStoredMaterial(rows[0]);
}

async function insertMaterial(
  db: StockWriteQueries,
  input: StockRawMaterialCodeInput,
): Promise<StockRawMaterialCode> {
  const rows = await db.query(
    `INSERT INTO ${tableName} (
       code,
       name,
       category_code,
       category_name
     )
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (code) DO NOTHING
     RETURNING ${selectColumns}`,
    [input.code, input.name, input.category_code, input.category_name],
  );

  if (rows.length !== 1) {
    throw new RawMaterialCodeError(
      "MATERIAL_CODE_EXISTS",
      `รหัสวัตถุดิบ ${input.code} มีอยู่ในระบบแล้ว`,
      409,
    );
  }

  return readStoredMaterial(rows[0]);
}

async function updateMaterial(
  db: StockWriteQueries,
  input: StockRawMaterialCodeInput,
  previous: StockRawMaterialCode,
  isActive: boolean,
): Promise<StockRawMaterialCode> {
  if (
    sameStockRawMaterialCode(input, previous) &&
    isActive === previous.is_active
  ) {
    return previous;
  }

  const rows = await db.query(
    `UPDATE ${tableName}
     SET
       name = $2,
       category_code = $3,
       category_name = $4,
       is_active = $5,
       updated_at = clock_timestamp()
     WHERE code = $1
       AND updated_at = $6::timestamptz
     RETURNING ${selectColumns}`,
    [
      input.code,
      input.name,
      input.category_code,
      input.category_name,
      isActive,
      previous.updated_at,
    ],
  );

  if (rows.length !== 1) {
    throw new RawMaterialCodeError(
      "MATERIAL_CODE_CHANGED",
      "ข้อมูลวัตถุดิบมีการเปลี่ยนแปลง กรุณาโหลดข้อมูลใหม่",
      409,
    );
  }

  return readStoredMaterial(rows[0]);
}

/* ---------------- Manual hard delete ---------------- */

async function deleteMaterial(body: Record<string, unknown>) {
  onlyFields(body, ["action", "code", "expected_updated_at"]);

  const code = body.code;
  const expectedUpdatedAt = body.expected_updated_at;

  if (
    !isMaterialCode(code) ||
    typeof expectedUpdatedAt !== "string" ||
    !Number.isFinite(Date.parse(expectedUpdatedAt))
  ) {
    return invalid();
  }

  await withStockWriteTransaction(async (db) => {
    await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    await lockMaterialCodes(db);

    // Keep schema changes that add foreign keys from racing the safety check.
    await db.query(`LOCK TABLE ${tableName} IN ROW EXCLUSIVE MODE`);

    const previous = await findMaterial(db, code, true);

    if (!previous) {
      throw new RawMaterialCodeError(
        "MATERIAL_CODE_NOT_FOUND",
        "ไม่พบรหัสวัตถุดิบ",
        404,
      );
    }

    if (previous.updated_at !== expectedUpdatedAt) {
      throw new RawMaterialCodeError(
        "MATERIAL_CODE_CHANGED",
        "ข้อมูลมีการเปลี่ยนแปลง กรุณาโหลดข้อมูลใหม่",
        409,
      );
    }

    // Do not allow a master-code delete to cascade into other tables.
    const dependencies = await db.query(
      `SELECT EXISTS (
         SELECT 1
         FROM pg_catalog.pg_constraint
         WHERE contype = 'f'
           AND confrelid = pg_catalog.to_regclass($1::text)
           AND confdeltype IN ('c', 'n', 'd')
       ) AS unsafe_delete`,
      [businessContext() ? businessContext()!.schema + ".m_stock_raw_material_codes" : tableName],
    );

    if (dependencies.length !== 1 || dependencies[0]?.unsafe_delete !== false) {
      throw new RawMaterialCodeError(
        "MATERIAL_CODE_DELETE_BLOCKED",
        "ไม่สามารถลบได้ เนื่องจากอาจกระทบข้อมูลที่เกี่ยวข้อง",
        409,
      );
    }

    const rows = await db.query(
      `DELETE FROM ${tableName}
       WHERE code = $1
         AND updated_at = $2::timestamptz
       RETURNING code`,
      [code, expectedUpdatedAt],
    );

    if (rows.length !== 1 || rows[0]?.code !== code) {
      throw new RawMaterialCodeError(
        "MATERIAL_CODE_CHANGED",
        "ไม่สามารถยืนยันรายการที่ลบได้ กรุณาโหลดข้อมูลใหม่",
        409,
      );
    }
  });

  return NextResponse.json(
    {
      ok: true,
      action: "delete",
      code,
    },
    { headers },
  );
}

/* ---------------- Manual create / update / delete ---------------- */

async function saveMaterial(
  request: NextRequest,
  user: AuthenticatedFactoryUser,
) {
  const body = record(await readJsonBody(request));

  const action = body.action;

  if (action === "delete") {
    // A permanent delete must always require the actual module permission.
    requireFactoryModule(user, moduleKey);

    return deleteMaterial(body);
  }

  if (action !== "create" && action !== "update") {
    return invalid();
  }

  onlyFields(
    body,
    action === "create"
      ? ["action", "material"]
      : ["action", "material", "is_active", "expected_updated_at"],
  );

  const input = readMaterialInput(body.material);

  if (action === "create") {
    const material = await withStockWriteTransaction(async (db) => {
      await lockMaterialCodes(db);

      return insertMaterial(db, input);
    });

    return NextResponse.json(
      {
        ok: true,
        action,
        material,
      },
      { status: 201, headers },
    );
  }

  const isActive = body.is_active;
  const expectedUpdatedAt = body.expected_updated_at;

  if (
    typeof isActive !== "boolean" ||
    typeof expectedUpdatedAt !== "string" ||
    !Number.isFinite(Date.parse(expectedUpdatedAt))
  ) {
    return invalid();
  }

  const material = await withStockWriteTransaction(async (db) => {
    await lockMaterialCodes(db);

    const previous = await findMaterial(db, input.code, true);

    if (!previous) {
      throw new RawMaterialCodeError(
        "MATERIAL_CODE_NOT_FOUND",
        "ไม่พบรหัสวัตถุดิบ",
        404,
      );
    }

    if (previous.updated_at !== expectedUpdatedAt) {
      throw new RawMaterialCodeError(
        "MATERIAL_CODE_CHANGED",
        "ข้อมูลมีการเปลี่ยนแปลง กรุณาโหลดข้อมูลใหม่",
        409,
      );
    }

    return updateMaterial(db, input, previous, isActive);
  });

  return NextResponse.json(
    {
      ok: true,
      action,
      material,
    },
    { headers },
  );
}

/* ---------------- Excel import request ---------------- */

async function readImportRequest(request: NextRequest) {
  const contentType = request.headers.get("content-type");

  if (
    !contentType ||
    contentType.split(";")[0].trim().toLowerCase() !== "multipart/form-data"
  ) {
    return invalid();
  }

  const bytes = await readRequestBytes(request, maxImportBytes);

  let form: FormData;

  try {
    form = await new Request(request.url, {
      method: "POST",
      headers: {
        "Content-Type": contentType,
      },
      body: Uint8Array.from(bytes).buffer,
    }).formData();
  } catch {
    return invalid();
  }

  const action = form.get("action");

  if (action !== "import_preview" && action !== "import_confirm") {
    return invalid();
  }

  const allowed = ["action", "file"];

  if (action === "import_confirm") {
    allowed.push("preview_token");
  }

  for (const key of form.keys()) {
    if (!allowed.includes(key) || form.getAll(key).length !== 1) {
      return invalid();
    }
  }

  const file = form.get("file");

  if (
    file === null ||
    typeof file === "string" ||
    !isStockRawMaterialCodeText(file.name) ||
    !file.name.toLowerCase().endsWith(".xlsx") ||
    file.name.length > maxFileNameLength ||
    file.size === 0 ||
    file.size >= maxImportBytes
  ) {
    return invalid();
  }

  const previewToken = form.get("preview_token");

  if (action === "import_confirm" && !isSha256(previewToken)) {
    return invalid();
  }

  return {
    action,
    file,
    previewToken: typeof previewToken === "string" ? previewToken : null,
  };
}

/* ---------------- Excel import plan ---------------- */

function buildImportPlan(
  parsed: StockRawMaterialCodesExcelImport,
  existing: readonly StockRawMaterialCode[],
): StockRawMaterialCodeImportPlanEntry[] {
  const existingByCode = new Map(
    existing.map((material) => [material.code, material]),
  );

  return parsed.rows.map((row) => ({
    row,
    action: resolveStockRawMaterialCodeImportAction(row, existingByCode),
    existing: existingByCode.get(row.code) ?? null,
  }));
}

function buildImportSummary(
  parsed: StockRawMaterialCodesExcelImport,
  entries: readonly StockRawMaterialCodeImportPlanEntry[],
) {
  const summary = blankStockRawMaterialCodeImportSummary();

  summary.total_rows = parsed.rows.length;

  for (const entry of entries) {
    switch (entry.action) {
      case "insert":
        summary.insert_count += 1;
        break;

      case "update":
        summary.update_count += 1;
        break;

      case "unchanged":
        summary.unchanged_count += 1;
        break;
    }
  }

  summary.warning_count = parsed.issues.filter(
    (issue) => issue.severity === "warning",
  ).length;

  summary.error_count = parsed.issues.filter(
    (issue) => issue.severity === "error",
  ).length;

  return summary;
}

function createPreviewToken(
  user: AuthenticatedFactoryUser,
  fileName: string,
  fileHash: string,
  parsed: StockRawMaterialCodesExcelImport,
  entries: readonly StockRawMaterialCodeImportPlanEntry[],
): string {
  return sha256(
    JSON.stringify([
      previewVersion,
      user.id,
      fileName,
      fileHash,
      parsed,
      entries,
    ]),
  );
}

/* ---------------- Excel preview / confirm ---------------- */

async function importMaterials(
  request: NextRequest,
  user: AuthenticatedFactoryUser,
) {
  const input = await readImportRequest(request);

  const bytes = await input.file.arrayBuffer();

  const parsed = await parseStockRawMaterialCodesExcel(bytes);

  const fileHash = sha256(new Uint8Array(bytes));

  if (input.action === "import_preview") {
    const entries = await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );

      const existing = await readMaterials(db);

      return buildImportPlan(parsed, existing);
    });

    const summary = buildImportSummary(parsed, entries);

    const canConfirm = summary.total_rows > 0 && summary.error_count === 0;

    const preview: StockRawMaterialCodeImportPreview = {
      file_name: input.file.name,
      sheet_name: parsed.sheet_name,
      summary,
      entries,
      issues: parsed.issues,
      can_confirm: canConfirm,

      preview_token: canConfirm
        ? createPreviewToken(user, input.file.name, fileHash, parsed, entries)
        : null,
    };

    return NextResponse.json(
      {
        ok: true,
        action: "preview",
        preview,
      },
      { headers },
    );
  }

  const result = await withStockWriteTransaction(async (db) => {
    await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");

    await lockMaterialCodes(db);

    const existing = await readMaterials(db);

    const entries = buildImportPlan(parsed, existing);

    const summary = buildImportSummary(parsed, entries);

    if (summary.total_rows === 0 || summary.error_count > 0) {
      throw new RawMaterialCodeError(
        "INVALID_IMPORT",
        "ข้อมูล Excel ไม่ผ่านการตรวจสอบ",
      );
    }

    const expectedToken = createPreviewToken(
      user,
      input.file.name,
      fileHash,
      parsed,
      entries,
    );

    if (input.previewToken !== expectedToken) {
      throw new RawMaterialCodeError(
        "STALE_PREVIEW",
        "ไฟล์หรือข้อมูลทะเบียนมีการเปลี่ยนแปลง กรุณาตรวจสอบ Excel ใหม่",
        409,
      );
    }

    let inserted = 0;
    let updated = 0;
    let unchanged = 0;

    for (const entry of entries) {
      switch (entry.action) {
        case "insert": {
          await insertMaterial(db, entry.row);

          inserted += 1;
          break;
        }

        case "update": {
          if (!entry.existing) {
            return invalidStored();
          }

          // Preserve the existing active status.
          // Excel import never reactivates an
          // inactive material automatically.
          await updateMaterial(
            db,
            entry.row,
            entry.existing,
            entry.existing.is_active,
          );

          updated += 1;
          break;
        }

        case "unchanged": {
          unchanged += 1;
          break;
        }
      }
    }

    // Verify persisted values before committing.
    const saved = await readMaterials(db);

    const savedByCode = new Map(
      saved.map((material) => [material.code, material]),
    );

    for (const entry of entries) {
      const material = savedByCode.get(entry.row.code);

      if (
        !material ||
        !sameStockRawMaterialCode(entry.row, material) ||
        material.is_active !== (entry.existing?.is_active ?? true)
      ) {
        return invalidStored();
      }
    }

    if (
      inserted !== summary.insert_count ||
      updated !== summary.update_count ||
      unchanged !== summary.unchanged_count
    ) {
      return invalidStored();
    }

    return {
      inserted,
      updated,
      unchanged,
      total: inserted + updated + unchanged,
    };
  });

  return NextResponse.json(
    {
      ok: true,
      action: "confirm",
      sheet_name: parsed.sheet_name,
      ...result,
    },
    {
      status: result.inserted > 0 ? 201 : 200,
      headers,
    },
  );
}

/* ---------------- Error responses ---------------- */

function errorResponse(error: unknown, writing: boolean) {
  if (error instanceof FactoryAuthError) {
    return authErrorResponse(error);
  }

  if (error instanceof RawMaterialCodeError) {
    return NextResponse.json(
      {
        ok: false,
        code: error.code,
        message: error.message,
      },
      {
        status: error.status,
        headers,
      },
    );
  }

  if (error instanceof StockRawMaterialCodesExcelError) {
    return NextResponse.json(
      {
        ok: false,
        code: error.code,
        message: error.message,
        issues: [
          {
            severity: "error",
            code: error.code,
            message: error.message,
            ...(error.cell ? { cell: error.cell } : {}),
            ...(error.sheet_name ? { sheet_name: error.sheet_name } : {}),
          },
        ],
      },
      {
        status: 400,
        headers,
      },
    );
  }

  if (error instanceof BackendError) {
    const uncertain = writing && error.code === "DB_TRANSACTION_FAILED";

    return NextResponse.json(
      {
        ok: false,

        code: uncertain
          ? "STOCK_RAW_MATERIAL_CODES_WRITE_UNCERTAIN"
          : "STOCK_RAW_MATERIAL_CODES_UNAVAILABLE",

        message: uncertain
          ? "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดข้อมูลล่าสุดก่อนบันทึกซ้ำ"
          : "ไม่สามารถเชื่อมต่อทะเบียนวัตถุดิบได้ในขณะนี้",
      },
      {
        status: 503,
        headers,
      },
    );
  }

  const code = writing
    ? "STOCK_RAW_MATERIAL_CODES_WRITE_FAILED"
    : "STOCK_RAW_MATERIAL_CODES_READ_FAILED";

  console.error(code);

  return NextResponse.json(
    {
      ok: false,
      code,
      message: writing
        ? "เกิดข้อผิดพลาดในการบันทึกทะเบียนวัตถุดิบ"
        : "เกิดข้อผิดพลาดในการอ่านทะเบียนวัตถุดิบ",
    },
    {
      status: 500,
      headers,
    },
  );
}

/* ---------------- GET ---------------- */

export async function GET(request: NextRequest) {
  try {
    await authorize();

    const params = request.nextUrl.searchParams;

    const action = params.get("action") ?? "list";

    if (action === "list") {
      if (
        params.size > 1 ||
        (params.size === 1 && params.get("action") !== "list")
      ) {
        return invalid();
      }

      const materials = await withStockWriteTransaction(async (db) => {
        await db.query(
          "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
        );

        return readMaterials(db);
      });

      return NextResponse.json(
        {
          ok: true,
          materials,
          total: materials.length,
        },
        { headers },
      );
    }

    if (action === "lookup") {
      if (
        params.size !== 2 ||
        params.getAll("action").length !== 1 ||
        params.getAll("code").length !== 1
      ) {
        return invalid();
      }

      const code = params.get("code");

      if (!isMaterialCode(code)) {
        return invalid();
      }

      const material = await withStockWriteTransaction(async (db) => {
        await db.query(
          "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
        );

        return findMaterial(db, code);
      });

      return NextResponse.json(
        {
          ok: true,
          found: material !== null,
          material,
        },
        { headers },
      );
    }

    return invalid();
  } catch (error) {
    return errorResponse(error, false);
  }
}

/* ---------------- POST ---------------- */

export async function POST(request: NextRequest) {
  const importing =
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ===
    "multipart/form-data";

  try {
    assertTrustedAuthRequest(
      request,
      importing ? maxImportBytes : maxBodyBytes,
    );

    assertCsrf(request);

    const user = await authorize();

    if (importing) {
      return await importMaterials(request, user);
    }

    return await saveMaterial(request, user);
  } catch (error) {
    return errorResponse(error, true);
  }
}
