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
  STOCK_RM_EXCEL_COLUMNS,
  STOCK_RM_MONTHS,
  STOCK_RM_MOVEMENT_FIELDS,
  STOCK_RM_SUMMARY_FIELDS,
  blankStockRmMovement,
  blankStockRmSheet,
  blankStockRmSummary,
  isStockRmDateInMonth,
  isStockRmPeriod,
  isStockRmYear,
  resolveStockRmImportPeriod,
  stockRmPeriodKey,
  isValidStockRmNumber,
  stockRmSourceSheetName,
  validateStockRmSheet,
  type StockRmDailyEntry,
  type StockRmMovementValues,
  type StockRmPeriod,
  type StockRmRow,
  type StockRmSheet,
  type StockRmYearMonthEntry,
} from "@/src/features/stock_rm_ff/stock_rm_ff_domain";
import {
  withStockWriteTransaction,
  type StockWriteQueries,
} from "../_lib/stock-write-database.ts";

import {
  parseStockRmFfReportWorkbookExcel,
  StockRmFfExcelError,
  type StockRmFfExcelSheet,
} from "../_lib/stock-rm-ff-import-parser";

const moduleKey = "stock_rm_ff";
const headers = { "Cache-Control": "no-store" };
const maxBodyBytes = 4 * 1024 * 1024;
const maxChangedRows = 2000;
const maxImportRows = 10_000;
const importScope = "replace_report_year_workbook_sheets";
const previewVersion = "rm-ff-workbook-v1";
const importBatchSize = 100;

// GET: { ok, sheet, revision } for one MONTH or YEAR snapshot.
// POST: { action: "save_sheet", period, expected_revision, changes, deleted_refs?, confirm_hard_delete? }.
// A ref is the exact Code New in that period, never a cross-period master lookup.
// Only MONTH allows new rows through save_sheet. Excel import supports YEAR and MONTH.
// GET action=list_years discovers persisted periods; multipart POST supports import_preview/import_confirm.
// Imports replace exact existing periods by cancelling old snapshot headers, not hard deleting them.
// Nonempty deleted_refs require confirm_hard_delete: true. Omitted rows are not deleted.
// Numeric text is kept as entered. No inventory or price formulas are applied.

function invalid(): never {
  throw new FactoryAuthError("INVALID_REQUEST", 400);
}

function invalidStored(): never {
  throw new Error("STOCK_RM_FF_SNAPSHOT_INVALID");
}

type Reject = () => never;

function record(
  value: unknown,
  reject: Reject = invalid,
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return reject();
  }
  return value as Record<string, unknown>;
}

function onlyFields(
  value: Record<string, unknown>,
  fields: readonly string[],
  reject: Reject = invalid,
): void {
  if (Object.keys(value).some((key) => !fields.includes(key))) reject();
}

function text(value: unknown, reject: Reject = invalid): string {
  if (typeof value !== "string" || value.includes("\0")) return reject();
  return value;
}

function nullableText(value: unknown, reject: Reject): string | null {
  return value === null ? null : text(value, reject);
}

function databaseId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[1-9]\d{0,18}$/.test(value) ||
    (value.length === 19 && value > "9223372036854775807")
  ) {
    return invalidStored();
  }
  return value;
}

function returnedId(rows: Record<string, unknown>[]): string {
  if (rows.length !== 1) return invalidStored();
  return databaseId(rows[0]?.id);
}

function parsePeriod(
  view: unknown,
  year: unknown,
  month?: unknown,
): StockRmPeriod {
  if (!isStockRmYear(year)) return invalid();
  if (view === "YEAR" && month === undefined) {
    return { view: "YEAR", year_be: year };
  }
  if (view === "MONTH") {
    const allowed = STOCK_RM_MONTHS.find((value) => value === month);
    if (allowed !== undefined) return { view: "MONTH", year_be: year, month: allowed };
  }
  return invalid();
}

function readQueryPeriod(params: URLSearchParams): StockRmPeriod {
  const view = params.get("view");
  const year = params.get("year_be");
  const month = params.get("month");
  if (year === null || !/^\d{4}$/.test(year)) return invalid();
  if (view === "YEAR" && params.size === 2 && month === null) {
    return parsePeriod(view, Number(year));
  }
  if (
    view === "MONTH" &&
    params.size === 3 &&
    month !== null &&
    /^\d{1,2}$/.test(month)
  ) {
    return parsePeriod(view, Number(year), Number(month));
  }
  return invalid();
}

function readBodyPeriod(value: unknown): StockRmPeriod {
  const source = record(value);
  if (source.view === "YEAR") {
    onlyFields(source, ["view", "year_be"]);
    return parsePeriod(source.view, source.year_be);
  }
  onlyFields(source, ["view", "year_be", "month"]);
  return parsePeriod(source.view, source.year_be, source.month);
}

function groupCode(period: StockRmPeriod): string {
  return period.view === "YEAR" ? "stock_rm_ff_year" : "stock_rm_ff_month";
}

function periodDate(period: StockRmPeriod): string {
  const month = period.view === "YEAR" ? 1 : period.month;
  return `${String(period.year_be - 543).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;
}

async function readBody(request: NextRequest): Promise<unknown> {
  const contentType = request.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (contentType !== "application/json" || !request.body) return invalid();

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let raw = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) return invalid();
      raw += decoder.decode(value, { stream: true });
    }
    return JSON.parse(raw + decoder.decode()) as unknown;
  } catch {
    await reader.cancel().catch(() => undefined);
    return invalid();
  } finally {
    reader.releaseLock();
  }
}

function numericText(value: unknown, reject: Reject): string {
  const raw = text(value, reject);
  if (!isValidStockRmNumber(raw)) return reject();
  return raw;
}

function readMovement(value: unknown, reject: Reject): StockRmMovementValues {
  const source = record(value, reject);
  onlyFields(source, STOCK_RM_MOVEMENT_FIELDS, reject);
  const movement = blankStockRmMovement();
  for (const field of STOCK_RM_MOVEMENT_FIELDS) {
    movement[field] = numericText(source[field], reject);
  }
  return movement;
}

function readCode(value: unknown, reject: Reject = invalid): string {
  const code = text(value, reject);
  if (!code.trim()) return reject();
  return code;
}

function readRow(
  value: unknown,
  period: StockRmPeriod,
  reject: Reject = invalid,
): StockRmRow {
  const row = record(value, reject);
  onlyFields(
    row,
    ["item", "summary", "remark", "daily", "year_months"],
    reject,
  );
  const item = record(row.item, reject);
  onlyFields(item, ["no", "code_new", "name"], reject);
  const no = item.no;
  if (typeof no !== "number" || !Number.isSafeInteger(no) || no < 1)
    return reject();
  const codeNew = readCode(item.code_new, reject);
  const name = nullableText(item.name, reject);
  if (name !== null && !name.trim()) return reject();

  const source = record(row.summary, reject);
  onlyFields(source, STOCK_RM_SUMMARY_FIELDS, reject);
  const summary = blankStockRmSummary();
  for (const field of STOCK_RM_SUMMARY_FIELDS) {
    summary[field] = numericText(source[field], reject);
  }

  if (
    !Array.isArray(row.daily) ||
    row.daily.length > 31 ||
    (period.view === "YEAR" && row.daily.length !== 0)
  )
    return reject();
  const daily: StockRmDailyEntry[] = [];
  const dates = new Set<string>();
  for (const raw of row.daily as unknown[]) {
    const entry = record(raw, reject);
    onlyFields(entry, ["date", "values"], reject);
    const date = text(entry.date, reject);
    if (!isStockRmDateInMonth(date, period) || dates.has(date)) return reject();
    dates.add(date);
    daily.push({ date, values: readMovement(entry.values, reject) });
  }
  daily.sort((left, right) => left.date.localeCompare(right.date));

  if (
    !Array.isArray(row.year_months) ||
    row.year_months.length > 12 ||
    (period.view === "MONTH" && row.year_months.length !== 0)
  )
    return reject();
  const yearMonths: StockRmYearMonthEntry[] = [];
  const months = new Set<number>();
  for (const raw of row.year_months as unknown[]) {
    const entry = record(raw, reject);
    onlyFields(entry, ["month", "values"], reject);
    const month = STOCK_RM_MONTHS.find((value) => value === entry.month);
    if (month === undefined || months.has(month)) return reject();
    months.add(month);
    yearMonths.push({ month, values: readMovement(entry.values, reject) });
  }
  yearMonths.sort((left, right) => left.month - right.month);

  return {
    item: { no, code_new: codeNew, name },
    summary,
    remark: text(row.remark, reject),
    daily,
    year_months: yearMonths,
  };
}

function assertValidSheet(sheet: StockRmSheet, reject: Reject): void {
  if (Object.keys(validateStockRmSheet(sheet)).length > 0) reject();
  // Creation in the existing domain rejects duplicates after trimming.
  // Preserve original codes but reject ambiguous codes in a single period.
  const codes = new Set<string>();
  for (const row of sheet.rows) {
    const code = row.item.code_new.trim();
    if (codes.has(code)) reject();
    codes.add(code);
  }
}

function parseSave(value: unknown) {
  const body = record(value);
  onlyFields(body, [
    "action",
    "period",
    "expected_revision",
    "changes",
    "deleted_refs",
    "confirm_hard_delete",
  ]);
  if (body.action !== "save_sheet") return invalid();
  const period = readBodyPeriod(body.period);
  const expectedRevision = text(body.expected_revision);
  if (!/^[a-f0-9]{64}$/.test(expectedRevision)) return invalid();
  if (!Array.isArray(body.changes) || body.changes.length > maxChangedRows)
    return invalid();
  const changes = (body.changes as unknown[]).map((row) =>
    readRow(row, period),
  );
  assertValidSheet({ ...blankStockRmSheet(period), rows: changes }, invalid);

  const rawDeleted: unknown = Object.hasOwn(body, "deleted_refs")
    ? body.deleted_refs
    : [];
  if (
    !Array.isArray(rawDeleted) ||
    changes.length + rawDeleted.length > maxChangedRows
  ) {
    return invalid();
  }
  if (
    (Object.hasOwn(body, "confirm_hard_delete") &&
      typeof body.confirm_hard_delete !== "boolean") ||
    (rawDeleted.length > 0 && body.confirm_hard_delete !== true)
  ) {
    return invalid();
  }
  const deletedRefs: string[] = [];
  const seen = new Set(changes.map((row) => row.item.code_new.trim()));
  for (const value of rawDeleted as unknown[]) {
    const ref = readCode(value);
    if (seen.has(ref.trim())) return invalid();
    seen.add(ref.trim());
    deletedRefs.push(ref);
  }
  return { period, expectedRevision, changes, deletedRefs };
}

type StoredRow = {
  itemId: string;
  documentId: string;
  lineId: string;
  row: StockRmRow;
  sourceData: Record<string, unknown>;
  sourceFileName: string | null;
  sourceCellRange: string | null;
  createdAt: string;
  updatedAt: string;
};

function readStoredRow(
  raw: Record<string, unknown>,
  period: StockRmPeriod,
): StoredRow {
  const sourceData = record(raw.source_data, invalidStored);
  if (raw.source_sheet_name !== stockRmSourceSheetName(period))
    return invalidStored();
  // The master name is NOT evidence of a known source name when it is the
  // approved Code New fallback. Keep the nullable source name independently.
  const row = readRow(
    {
      item: {
        no: sourceData.no,
        code_new: raw.code_new,
        name: sourceData.item_name,
      },
      summary: sourceData.summary,
      remark: raw.remark,
      daily: sourceData.daily,
      year_months: sourceData.year_months,
    },
    period,
    invalidStored,
  );
  const createdAt = text(raw.created_at, invalidStored);
  const updatedAt = text(raw.updated_at, invalidStored);
  if (
    !Number.isFinite(Date.parse(createdAt)) ||
    !Number.isFinite(Date.parse(updatedAt))
  ) {
    return invalidStored();
  }
  return {
    itemId: databaseId(raw.item_id),
    documentId: databaseId(raw.document_id),
    lineId: databaseId(raw.line_id),
    row,
    sourceData,
    sourceFileName: nullableText(raw.source_file_name, invalidStored),
    sourceCellRange: nullableText(raw.source_cell_range, invalidStored),
    createdAt,
    updatedAt,
  };
}

async function readPeriod(
  db: StockWriteQueries,
  period: StockRmPeriod,
  lock: boolean,
): Promise<StoredRow[]> {
  const rows = await db.query(
    `SELECT
       i.id::text AS item_id,
       d.id::text AS document_id,
       l.id::text AS line_id,
       i.item_code AS code_new,
       COALESCE(l.note, '') AS remark,
       l.source_sheet_name,
       l.source_file_name,
       l.source_cell_range,
       l.source_data,
       to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
       to_char(l.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at
     FROM foliar_fertilizer.m_stock_documents d
     JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
     JOIN foliar_fertilizer.m_stock_items i ON i.id = l.item_id
     WHERE d.document_type = 'SNAPSHOT'
       AND d.source_group_code = $1
       AND d.document_date = $2::date
       AND d.status = 'CONFIRMED'
       AND i.item_type = 'RM'
       AND i.is_active = true
       AND l.owner_kind = 'COMPANY'
     ORDER BY l.id${lock ? " FOR UPDATE OF d, l, i" : ""}`,
    [groupCode(period), periodDate(period)],
  );
  const records = rows.map((row) => readStoredRow(row, period));
  const itemIds = new Set<string>();
  const documentIds = new Set<string>();
  const lineIds = new Set<string>();
  for (const entry of records) {
    if (
      itemIds.has(entry.itemId) ||
      documentIds.has(entry.documentId) ||
      lineIds.has(entry.lineId)
    ) {
      return invalidStored();
    }
    itemIds.add(entry.itemId);
    documentIds.add(entry.documentId);
    lineIds.add(entry.lineId);
  }
  // Stable within each period. Equal No. values retain the database line order.
  return records.sort((left, right) => left.row.item.no - right.row.item.no);
}

function periodResponse(period: StockRmPeriod, records: StoredRow[]) {
  const sheet: StockRmSheet = {
    ...blankStockRmSheet(period),
    rows: records.map((entry) => entry.row),
    created_at: records.reduce(
      (earliest, entry) =>
        !earliest || entry.createdAt < earliest ? entry.createdAt : earliest,
      "",
    ),
    updated_at: records.reduce(
      (latest, entry) => (entry.updatedAt > latest ? entry.updatedAt : latest),
      "",
    ),
  };
  assertValidSheet(sheet, invalidStored);
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        groupCode(period),
        period,
        records.map((entry) => [
          entry.itemId,
          entry.documentId,
          entry.lineId,
          entry.updatedAt,
          entry.row,
        ]),
      ]),
    )
    .digest("hex");
  return { sheet, revision };
}

function sourceDataFor(row: StockRmRow) {
  return {
    no: row.item.no,
    item_name: row.item.name,
    summary: row.summary,
    daily: row.daily,
    year_months: row.year_months,
  };
}

async function insertMaterial(
  db: StockWriteQueries,
  period: StockRmPeriod,
  row: StockRmRow,
) {
  // Deliberately create a new master for this period. No matching by code
  // across months/years. The workbook provides no verified stock unit.
  const itemId = returnedId(
    await db.query(
      `INSERT INTO foliar_fertilizer.m_stock_items (
       item_type, item_code, name, stock_unit
     ) VALUES ('RM', $1, $2, $3)
     RETURNING id::text AS id`,
      [row.item.code_new, row.item.name ?? row.item.code_new, ""],
    ),
  );
  const documentId = returnedId(
    await db.query(
      `INSERT INTO foliar_fertilizer.m_stock_documents (
       document_type, document_date, source_group_code, status
     ) VALUES ('SNAPSHOT', $1::date, $2, 'CONFIRMED')
     RETURNING id::text AS id`,
      [periodDate(period), groupCode(period)],
    ),
  );
  returnedId(
    await db.query(
      `INSERT INTO foliar_fertilizer.r_stock_document_lines (
       document_id, line_no, item_id, owner_kind, source_sheet_name, source_data, note
     ) VALUES ($1::bigint, 1, $2::bigint, 'COMPANY', $3, $4::json, $5)
     RETURNING id::text AS id`,
      [
        documentId,
        itemId,
        stockRmSourceSheetName(period),
        JSON.stringify(sourceDataFor(row)),
        row.remark,
      ],
    ),
  );
}

async function updateMaterial(
  db: StockWriteQueries,
  entry: StoredRow,
  row: StockRmRow,
) {
  // Never change a master, code, or row number through a snapshot edit.
  const id = returnedId(
    await db.query(
      `UPDATE foliar_fertilizer.r_stock_document_lines
     SET source_data = $2::json, note = $3, updated_at = clock_timestamp()
     WHERE id = $1::bigint AND document_id = $4::bigint AND item_id = $5::bigint
       AND owner_kind = 'COMPANY'
     RETURNING id::text AS id`,
      [
        entry.lineId,
        JSON.stringify({ ...entry.sourceData, ...sourceDataFor(row) }),
        row.remark,
        entry.documentId,
        entry.itemId,
      ],
    ),
  );
  if (id !== entry.lineId) return invalidStored();
}

class MaterialDeleteConflict extends Error {
  constructor() {
    super("STOCK_RM_FF_DELETE_CONFLICT");
    this.name = "MaterialDeleteConflict";
  }
}

function assertMaterialDeletedId(
  rows: Record<string, unknown>[],
  expectedId: string,
): void {
  if (rows.length !== 1 || rows[0]?.id !== expectedId) {
    // Throw inside the transaction to roll back every change in this draft.
    throw new MaterialDeleteConflict();
  }
}

async function deleteMaterial(
  db: StockWriteQueries,
  period: StockRmPeriod,
  entry: StoredRow,
): Promise<void> {
  if (hasOrganicPostings(entry)) throw new MaterialDeleteConflict();
  // readPeriod(..., true) has locked the document, line and item master.
  // A master belongs to one period only. Never follow a code across periods,
  // delete a shared document/master, or cascade into referenced records.
  const lines = await db.query(
    `DELETE FROM foliar_fertilizer.r_stock_document_lines AS l
     USING foliar_fertilizer.m_stock_documents AS d,
           foliar_fertilizer.m_stock_items AS i
     WHERE l.id = $1::bigint
       AND l.document_id = $2::bigint AND d.id = l.document_id
       AND l.item_id = $3::bigint AND i.id = l.item_id
       AND d.document_type = 'SNAPSHOT'
       AND d.source_group_code = $4
       AND d.document_date = $5::date
       AND d.status = 'CONFIRMED'
       AND i.item_type = 'RM' AND i.is_active = true
       AND l.owner_kind = 'COMPANY'
       AND l.source_sheet_name = $6
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines AS other
         WHERE other.id <> l.id
           AND (other.document_id = d.id OR other.item_id = i.id)
       )
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines AS child
         WHERE child.source_line_id = l.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.m_stock_documents AS child
         WHERE child.reference_document_id = d.id
       )
     RETURNING l.id::text AS id`,
    [
      entry.lineId,
      entry.documentId,
      entry.itemId,
      groupCode(period),
      periodDate(period),
      stockRmSourceSheetName(period),
    ],
  );
  assertMaterialDeletedId(lines, entry.lineId);

  const documents = await db.query(
    `DELETE FROM foliar_fertilizer.m_stock_documents AS d
     WHERE d.id = $1::bigint
       AND d.document_type = 'SNAPSHOT'
       AND d.source_group_code = $2
       AND d.document_date = $3::date
       AND d.status = 'CONFIRMED'
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines AS l
         WHERE l.document_id = d.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.m_stock_documents AS child
         WHERE child.reference_document_id = d.id
       )
     RETURNING d.id::text AS id`,
    [entry.documentId, groupCode(period), periodDate(period)],
  );
  assertMaterialDeletedId(documents, entry.documentId);

  const items = await db.query(
    `DELETE FROM foliar_fertilizer.m_stock_items AS i
     WHERE i.id = $1::bigint
       AND i.item_type = 'RM' AND i.is_active = true
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines AS l
         WHERE l.item_id = i.id
       )
     RETURNING i.id::text AS id`,
    [entry.itemId],
  );
  assertMaterialDeletedId(items, entry.itemId);
}

async function authorize() {
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  requireFactoryModule(user, moduleKey);
  return user;
}

function errorResponse(error: unknown, writing: boolean) {
  if (error instanceof FactoryAuthError) return authErrorResponse(error);
  if (error instanceof StockRmFfExcelError) {
    const status = error.code === "FILE_TOO_LARGE" ? 413
      : error.code === "IMPORT_SCOPE_INVALID" || error.code === "PREVIEW_STALE" ? 409 : 400;
    return NextResponse.json({
      ok: false, code: error.code, message: error.message,
      issues: [{ severity: "error", code: error.code, message: error.message,
        ...(error.cell ? { cell: error.cell } : {}),
        ...(error.sheet_name ? { sheet_name: error.sheet_name } : {}),
        ...(error.source_row !== undefined && Number.isSafeInteger(error.source_row) ? { source_row: error.source_row } : {}),
      }],
    }, { status, headers });
  }
  if (error instanceof MaterialDeleteConflict) {
    return NextResponse.json(
      {
        ok: false,
        code: "STOCK_RM_FF_DELETE_CONFLICT",
        message:
          "ไม่สามารถลบวัตถุดิบแบบถาวรได้ อาจมีรายการอื่นเชื่อมโยงอยู่ กรุณาตรวจสอบและโหลดข้อมูลใหม่",
      },
      { status: 409, headers },
    );
  }
  if (error instanceof BackendError) {
    const uncertain = writing && error.code === "DB_TRANSACTION_FAILED";
    return NextResponse.json(
      {
        ok: false,
        code: uncertain
          ? "STOCK_RM_FF_WRITE_UNCERTAIN"
          : "STOCK_RM_FF_UNAVAILABLE",
        message: uncertain
          ? "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดข้อมูลใหม่และตรวจสอบก่อนบันทึกซ้ำ"
          : writing
            ? "ไม่สามารถบันทึกสต็อกวัตถุดิบได้ในขณะนี้"
            : "ไม่สามารถอ่านข้อมูลสต็อกวัตถุดิบได้ในขณะนี้",
      },
      { status: 503, headers },
    );
  }
  const code = writing ? "STOCK_RM_FF_SAVE_FAILED" : "STOCK_RM_FF_READ_FAILED";
  console.error(code);
  return NextResponse.json(
    {
      ok: false,
      code,
      message: writing
        ? "เกิดข้อผิดพลาดในการบันทึกสต็อกวัตถุดิบ"
        : "เกิดข้อผิดพลาดในการอ่านสต็อกวัตถุดิบ",
    },
    { status: 500, headers },
  );
}

/* ---------------- Excel workbook preview / confirm ---------------- */

type ImportIssue = {
  severity: "error" | "warning";
  code: string;
  message: string;
  sheet_name?: string;
  cell?: string;
  source_row?: number;
};

type ReplacementState = {
  sheet: StockRmFfExcelSheet;
  records: StoredRow[];
  fingerprint: string;
  blocked: boolean;
};

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function excelError(code: string, message: string, sheet?: string): never {
  throw new StockRmFfExcelError(code, message, undefined, sheet);
}

// Limit the actual multipart stream, including its metadata and boundaries.
async function readImportForm(request: NextRequest): Promise<FormData> {
  const contentType = request.headers.get("content-type");
  if (!contentType || !request.body) return invalid();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) {
        excelError("FILE_TOO_LARGE", "ขนาดคำขอนำเข้า Excel ต้องไม่เกิน 4 MiB");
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
  try {
    return await new Request(request.url, {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: bytes.buffer,
    }).formData();
  } catch {
    return invalid();
  }
}

async function readImportRequest(request: NextRequest) {
  const form = await readImportForm(request);
  const action = form.get("action");
  if (action !== "import_preview" && action !== "import_confirm") return invalid();
  if (form.get("import_scope") !== importScope) {
    return excelError("IMPORT_SCOPE_REQUIRED", "กรุณาระบุขอบเขตการแทนที่เฉพาะงวดที่มีข้อมูลใน Excel");
  }
  // Preview may specify the full BE year (needed for annual-only workbooks).
  // Confirm must repeat the exact year returned by Preview.
  const allowed = ["action", "import_scope", "file", "report_year_be"];
  if (action === "import_confirm") allowed.push("preview_token");
  for (const key of form.keys()) {
    if (!allowed.includes(key) || form.getAll(key).length !== 1) return invalid();
  }
  const file = form.get("file");
  if (
    file === null || typeof file === "string" ||
    !file.name.toLowerCase().endsWith(".xlsx") ||
    file.name.includes("\0") || /[\uD800-\uDFFF]/u.test(file.name) ||
    file.name.length > 255 || file.size === 0 || file.size >= maxBodyBytes
  ) return invalid();
  const rawYear = form.get("report_year_be");
  let year: number | undefined;
  if (rawYear !== null) {
    if (typeof rawYear !== "string" || !/^\d{4}$/.test(rawYear) || !isStockRmYear(Number(rawYear))) {
      return excelError("INVALID_REPORT_YEAR", "กรุณาระบุปีรายงาน พ.ศ. แบบเต็ม 4 หลัก");
    }
    year = Number(rawYear);
  }
  const token = form.get("preview_token");
  if (action === "import_confirm" &&
    (year === undefined || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))) return invalid();
  return { action, file, year, token };
}

/** Check the parser output against the existing strict row/period contract. */
function validateImportSheets(year: number, sheets: readonly StockRmFfExcelSheet[]): number {
  if (!isStockRmYear(year) || sheets.length === 0 || sheets.length > 14) return invalid();
  const keys = new Set<string>();
  let total = 0;
  for (const sheet of sheets) {
    const reject = () => excelError("INVALID_IMPORT_SHEET", "โครงสร้างหรือข้อมูลชีตไม่ถูกต้อง", sheet.excel_sheet_name);
    const period = resolveStockRmImportPeriod(year, sheet.excel_sheet_name);
    if (!period || !isStockRmPeriod(sheet.period) ||
      stockRmPeriodKey(period) !== stockRmPeriodKey(sheet.period) ||
      sheet.id !== stockRmPeriodKey(period) || keys.has(sheet.id) ||
      sheet.source_sheet_name !== stockRmSourceSheetName(period) ||
      !Array.isArray(sheet.rows) || sheet.rows.length === 0 ||
      !Array.isArray(sheet.source_rows) || sheet.source_rows.length !== sheet.rows.length) return reject();
    keys.add(sheet.id);
    total += sheet.rows.length;
    if (total > maxImportRows) return excelError("TOO_MANY_ROWS", "นำเข้าได้ไม่เกิน 10,000 รายการต่อไฟล์");
    for (const count of [sheet.skipped_total_rows, sheet.skipped_footer_rows, sheet.skipped_outside_month_zero_cells, sheet.skipped_unmapped_cells]) {
      if (!Number.isSafeInteger(count) || count < 0) return reject();
    }
    let previous = STOCK_RM_EXCEL_COLUMNS.first_data_row - 1;
    const rows = sheet.rows.map((row, index) => {
      const sourceRow = sheet.source_rows[index];
      if (!Number.isSafeInteger(sourceRow) || sourceRow <= previous || sourceRow > maxImportRows) return reject();
      previous = sourceRow;
      const checked = readRow(row, period, reject);
      if (checked.item.code_new !== checked.item.code_new.trim() || checked.item.name !== null) return reject();
      // readRow sorts details and normalizes structure. The parser is expected
      // to have returned that exact shape; do not silently normalize a mismatch.
      if (JSON.stringify(checked) !== JSON.stringify(row)) return reject();
      return checked;
    });
    assertValidSheet({ ...blankStockRmSheet(period), rows }, reject);
  }
  return total;
}

async function hasReplacementReferences(db: StockWriteQueries, records: readonly StoredRow[]): Promise<boolean> {
  if (records.length === 0) return false;
  const targets = records.map((entry) => ({
    item_id: entry.itemId, document_id: entry.documentId, line_id: entry.lineId,
  }));
  const rows = await db.query(
    `WITH targets AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb)
       AS t(item_id bigint, document_id bigint, line_id bigint)
     )
     SELECT EXISTS (
       SELECT 1 FROM targets t
       JOIN foliar_fertilizer.r_stock_document_lines l
         ON (l.item_id = t.item_id OR l.document_id = t.document_id)
        AND l.id <> t.line_id
       UNION ALL
       SELECT 1 FROM targets t
       JOIN foliar_fertilizer.m_stock_documents d
         ON d.reference_document_id = t.document_id
       UNION ALL
       SELECT 1 FROM targets t
       JOIN foliar_fertilizer.r_stock_document_lines l
         ON l.source_line_id = t.line_id
     ) AS blocked`,
    [JSON.stringify(targets)],
  );
  if (rows.length !== 1 || typeof rows[0]?.blocked !== "boolean") return invalidStored();
  return rows[0].blocked;
}

// Inspect the whole confirmed document scope, not only rows visible through
// the existing active-RM/COMPANY joins. Never cancel foreign or hidden rows.
function hasOrganicPostings(entry: StoredRow) {
  return Object.keys(entry.sourceData.organic_postings ?? {}).length > 0;
}

async function readReplacementState(db: StockWriteQueries, sheet: StockRmFfExcelSheet, lock: boolean): Promise<ReplacementState> {
  const period = sheet.period;
  const scope = [groupCode(period), periodDate(period)];
  const documents = await db.query(
    `SELECT d.id::text AS id, d.customer_id::text AS customer_id,
       d.reference_document_id::text AS reference_document_id,
       md5(to_jsonb(d)::text) AS fingerprint
     FROM foliar_fertilizer.m_stock_documents d
     WHERE d.document_type = 'SNAPSHOT' AND d.source_group_code = $1
       AND d.document_date = $2::date AND d.status = 'CONFIRMED'
     ORDER BY d.id${lock ? " FOR UPDATE OF d" : ""}`,
    scope,
  );
  const records = await readPeriod(db, period, lock);
  const lines = await db.query(
    `SELECT l.id::text AS id, l.document_id::text AS document_id,
       l.line_no, l.owner_customer_id::text AS owner_customer_id,
       l.source_line_id::text AS source_line_id,
       md5(to_jsonb(l)::text) AS fingerprint
     FROM foliar_fertilizer.m_stock_documents d
     JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
     WHERE d.document_type = 'SNAPSHOT' AND d.source_group_code = $1
       AND d.document_date = $2::date AND d.status = 'CONFIRMED'
     ORDER BY d.id, l.id`,
    scope,
  );
  const documentIds = new Set(records.map((entry) => entry.documentId));
  const lineById = new Map(records.map((entry) => [entry.lineId, entry]));
  let blocked = documents.length !== records.length || lines.length !== records.length ||
    documents.some((row) => !documentIds.has(databaseId(row.id)) || row.customer_id !== null || row.reference_document_id !== null) ||
    lines.some((row) => lineById.get(databaseId(row.id))?.documentId !== databaseId(row.document_id) ||
      row.line_no !== 1 || row.owner_customer_id !== null || row.source_line_id !== null);
  if (!blocked) blocked = records.some(hasOrganicPostings) || await hasReplacementReferences(db, records);
  const fingerprint = sha256(JSON.stringify([
    periodResponse(period, records).revision,
    documents, lines, records.map(({ sourceData }) => sourceData), blocked,
  ]));
  return { sheet, records, fingerprint, blocked };
}

async function lockPeriod(db: StockWriteQueries, period: StockRmPeriod): Promise<void> {
  // Identical lock for ordinary JSON save and Excel import.
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtext($1::text), $2::integer)",
    [groupCode(period), period.year_be * 100 + (period.view === "MONTH" ? period.month : 0)],
  );
}

async function readWorkbookState(db: StockWriteQueries, sheets: readonly StockRmFfExcelSheet[], lock: boolean): Promise<ReplacementState[]> {
  if (lock) {
    const ordered = [...sheets].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const sheet of ordered) await lockPeriod(db, sheet.period);
  }
  const states: ReplacementState[] = [];
  for (const sheet of sheets) states.push(await readReplacementState(db, sheet, lock));
  return states;
}

function assertReturnedIds(rows: Record<string, unknown>[], expected: readonly string[]): void {
  const actual = new Set(rows.map((row) => databaseId(row.id)));
  if (rows.length !== expected.length || actual.size !== expected.length || expected.some((id) => !actual.has(id))) return invalidStored();
}

async function cancelImportSnapshots(db: StockWriteQueries, state: ReplacementState): Promise<void> {
  if (state.blocked) return excelError("IMPORT_SCOPE_INVALID", "พบข้อมูลเดิมที่ไม่สามารถแทนที่ได้", state.sheet.excel_sheet_name);
  if (state.records.length === 0) return;
  const period = state.sheet.period;
  const ids = state.records.map((entry) => entry.documentId);
  const updated = await db.query(
    `UPDATE foliar_fertilizer.m_stock_documents d
     SET status = 'CANCELLED', updated_at = clock_timestamp()
     WHERE d.id = ANY(string_to_array($1, ',')::bigint[])
       AND d.document_type = 'SNAPSHOT' AND d.source_group_code = $2
       AND d.document_date = $3::date AND d.status = 'CONFIRMED'
     RETURNING d.id::text AS id`,
    [ids.join(","), groupCode(period), periodDate(period)],
  );
  assertReturnedIds(updated, ids);
}

function importSourceData(row: StockRmRow, sheet: StockRmFfExcelSheet, index: number, reportYearBe: number) {
  return {
    ...sourceDataFor(row),
    source_row: sheet.source_rows[index],
    excel_sheet_name: sheet.excel_sheet_name,
    report_year_be: reportYearBe,
  };
}

function importCellRange(sheet: StockRmFfExcelSheet, index: number): string {
  const row = sheet.source_rows[index];
  return `A${row}:${sheet.period.view === "YEAR" ? "CI" : "FZ"}${row}`;
}

// Batch each period, but never match or update an existing master by code.
// Code New is unique within this batch; returned IDs may have arbitrary order.
async function insertImportRows(db: StockWriteQueries, sheet: StockRmFfExcelSheet, fileName: string, reportYearBe: number): Promise<void> {
  for (let offset = 0; offset < sheet.rows.length; offset += importBatchSize) {
    const batch = sheet.rows.slice(offset, offset + importBatchSize);
    const items = await db.query(
      `INSERT INTO foliar_fertilizer.m_stock_items (item_type, item_code, name, stock_unit)
       SELECT 'RM', i.code_new, i.name, ''
       FROM json_to_recordset($1::json) AS i(code_new text, name text)
       RETURNING id::text AS id, item_code AS code_new, name, stock_unit`,
      [JSON.stringify(batch.map(({ item }) => ({ code_new: item.code_new, name: item.name ?? item.code_new })))],
    );
    const byCode = new Map<string, string>();
    const itemIds = new Set<string>();
    for (const item of items) {
      const code = text(item.code_new, invalidStored);
      const id = databaseId(item.id);
      if (byCode.has(code) || itemIds.has(id) || item.name !== code || item.stock_unit !== "") return invalidStored();
      byCode.set(code, id);
      itemIds.add(id);
    }
    if (items.length !== batch.length || byCode.size !== batch.length) return invalidStored();
    const documents = await db.query(
      `INSERT INTO foliar_fertilizer.m_stock_documents (document_type, document_date, source_group_code, status)
       SELECT 'SNAPSHOT', $1::date, $2, 'CONFIRMED' FROM generate_series(1, $3::integer)
       RETURNING id::text AS id`,
      [periodDate(sheet.period), groupCode(sheet.period), batch.length],
    );
    const documentIds = documents.map((row) => databaseId(row.id));
    if (documentIds.length !== batch.length || new Set(documentIds).size !== batch.length) return invalidStored();
    const payload = batch.map((row, index) => {
      const itemId = byCode.get(row.item.code_new);
      if (!itemId) return invalidStored();
      const sourceIndex = offset + index;
      return {
        document_id: documentIds[index], item_id: itemId,
        source_cell_range: importCellRange(sheet, sourceIndex),
        source_data: importSourceData(row, sheet, sourceIndex, reportYearBe),
        note: row.remark,
      };
    });
    const inserted = await db.query(
      `INSERT INTO foliar_fertilizer.r_stock_document_lines (
         document_id, line_no, item_id, owner_kind, source_file_name,
         source_sheet_name, source_cell_range, source_data, note
       ) SELECT i.document_id::bigint, 1, i.item_id::bigint, 'COMPANY', $1,
           $2, i.source_cell_range, i.source_data, i.note
       FROM json_to_recordset($3::json) AS i(document_id text, item_id text,
         source_cell_range text, source_data json, note text)
       ORDER BY (i.source_data->>'source_row')::integer
       RETURNING document_id::text AS id`,
      [fileName, sheet.source_sheet_name, JSON.stringify(payload)],
    );
    assertReturnedIds(inserted, documentIds);
  }
}

function verifyImportedRows(state: ReplacementState, fileName: string, reportYearBe: number): void {
  const { sheet, records, blocked } = state;
  if (blocked || records.length !== sheet.rows.length) return invalidStored();
  const byCode = new Map(records.map((entry) => [entry.row.item.code_new, entry]));
  for (const [index, row] of sheet.rows.entries()) {
    const saved = byCode.get(row.item.code_new);
    if (!saved || JSON.stringify(saved.row) !== JSON.stringify(row) ||
      saved.sourceData.source_row !== sheet.source_rows[index] ||
      saved.sourceData.excel_sheet_name !== sheet.excel_sheet_name ||
      saved.sourceData.report_year_be !== reportYearBe ||
      saved.sourceFileName !== fileName || saved.sourceCellRange !== importCellRange(sheet, index)) return invalidStored();
  }
}

function previewIssues(states: readonly ReplacementState[]): ImportIssue[] {
  const issues: ImportIssue[] = [];
  for (const { sheet, records, blocked } of states) {
    if (records.length > 0) {
      issues.push({ severity: "warning", code: "PERIOD_WILL_BE_REPLACED", sheet_name: sheet.excel_sheet_name,
        message: `งวด ${sheet.period_caption}: จะแทนที่ ${records.length} รายการเดิม (รวมรายการที่เพิ่มเอง) ด้วย ${sheet.rows.length} รายการจาก Excel โดยเก็บ Snapshot เดิมไว้` });
    }
    if (blocked) issues.push({ severity: "error", code: "IMPORT_SCOPE_INVALID", sheet_name: sheet.excel_sheet_name,
      message: "พบข้อมูลเดิมที่มีการอ้างอิง รายการซ่อนอยู่ หรือโครงสร้างไม่ตรงกับ Stock RM FF ไม่สามารถแทนที่ได้" });
  }
  return issues;
}

async function importMaterials(request: NextRequest, user: AuthenticatedFactoryUser) {
  const input = await readImportRequest(request);
  const bytes = await input.file.arrayBuffer();
  const parsed = await parseStockRmFfReportWorkbookExcel(bytes, input.year);
  const { report_year_be: year, sheets } = parsed;
  if (input.year !== undefined && input.year !== year) return excelError("REPORT_YEAR_MISMATCH", "ปีในไฟล์ไม่ตรงกับปีที่ระบุ");
  const totalRows = validateImportSheets(year, sheets);
  const fileHash = sha256(new Uint8Array(bytes));
  const parsedHash = sha256(JSON.stringify(parsed));
  // Optimistic concurrency fingerprint, not an authorization credential.
  // Auth, module access and CSRF are checked independently on each request.
  const createToken = (states: readonly ReplacementState[]) => sha256(JSON.stringify([
    previewVersion, importScope, moduleKey, user.id, year, input.file.name,
    fileHash, parsedHash,
    states.map(({ sheet, fingerprint }) => [sheet.id, groupCode(sheet.period), periodDate(sheet.period), fingerprint]),
  ]));

  if (input.action === "import_preview") {
    const states = await withStockWriteTransaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      return readWorkbookState(db, sheets, false);
    });
    const issues: ImportIssue[] = [...parsed.issues, ...previewIssues(states)];
    const errorCount = issues.filter((issue) => issue.severity === "error").length;
    return NextResponse.json({ ok: true, action: "preview", preview: {
      import_scope: importScope, report_year_be: year,
      source: { report_year_be: year, file_name: input.file.name, sheet_names: sheets.map((sheet) => sheet.excel_sheet_name) },
      summary: { sheet_count: sheets.length, total_rows: totalRows, valid_rows: totalRows,
        invalid_rows: 0, warning_count: issues.length - errorCount, error_count: errorCount },
      existing_rows: states.reduce((sum, state) => sum + state.records.length, 0),
      sheets: states.map(({ sheet, records }) => ({ ...sheet, sheet_name: sheet.excel_sheet_name,
        report_year_be: year, existing_rows: records.length })),
      issues, can_confirm: errorCount === 0,
      preview_token: errorCount === 0 ? createToken(states) : null,
    } }, { headers });
  }

  const result = await withStockWriteTransaction(async (db) => {
    await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    const states = await readWorkbookState(db, sheets, true);
    if (states.some((state) => state.blocked)) return excelError("IMPORT_SCOPE_INVALID", "พบข้อมูลเดิมที่ไม่สามารถแทนที่ได้");
    if (input.token !== createToken(states)) return excelError("PREVIEW_STALE", "ไฟล์หรือข้อมูลเดิมมีการเปลี่ยนแปลง กรุณาตรวจสอบ Excel ใหม่ก่อนยืนยัน");
    // All scopes are validated and locked before any write. A failure in any
    // sheet rolls back the entire workbook, including cancelled snapshots.
    for (const state of states) {
      await cancelImportSnapshots(db, state);
      await insertImportRows(db, state.sheet, input.file.name, year);
      verifyImportedRows(await readReplacementState(db, state.sheet, false), input.file.name, year);
    }
    return { imported: totalRows,
      sheets: states.map(({ sheet, records }) => ({ id: sheet.id, period: sheet.period,
        sheet_name: sheet.excel_sheet_name, imported: sheet.rows.length, replaced: records.length })),
    };
  });
  return NextResponse.json({ ok: true, action: "confirm", import_scope: importScope,
    report_year_be: year, ...result }, { status: 201, headers });
}

/* ---------------- GET: discover persisted years and periods ---------------- */

async function listReportYears(db: StockWriteQueries) {
  const records = await db.query(
    `SELECT DISTINCT d.source_group_code,
       to_char(d.document_date, 'YYYY-MM-DD') AS document_date,
       l.source_sheet_name
     FROM foliar_fertilizer.m_stock_documents d
     JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
     JOIN foliar_fertilizer.m_stock_items i ON i.id = l.item_id
     WHERE d.document_type = 'SNAPSHOT' AND d.status = 'CONFIRMED'
       AND d.source_group_code IN ($1, $2)
       AND i.item_type = 'RM' AND i.is_active = true AND l.owner_kind = 'COMPANY'`,
    ["stock_rm_ff_year", "stock_rm_ff_month"],
  );
  const byPeriod = new Map<string, StockRmPeriod>();
  for (const entry of records) {
    const code = text(entry.source_group_code, invalidStored);
    const date = text(entry.document_date, invalidStored);
    const match = /^(\d{4})-(\d{2})-01$/.exec(date);
    if (!match) return invalidStored();
    const year = Number(match[1]) + 543;
    const month = Number(match[2]);
    const candidate = code === "stock_rm_ff_year" ? { view: "YEAR", year_be: year }
      : code === "stock_rm_ff_month" ? { view: "MONTH", year_be: year, month } : null;
    if (!isStockRmPeriod(candidate) || periodDate(candidate) !== date ||
      stockRmSourceSheetName(candidate) !== entry.source_sheet_name) return invalidStored();
    byPeriod.set(stockRmPeriodKey(candidate), candidate);
  }
  const periods = [...byPeriod.values()].sort((a, b) => b.year_be - a.year_be ||
    (a.view === "YEAR" ? 0 : a.month) - (b.view === "YEAR" ? 0 : b.month));
  const years = [...new Set(periods.map((period) => period.year_be))];
  const annualYears = [...new Set(periods.filter((period) => period.view === "YEAR").map((period) => period.year_be))];
  const monthlyYears = [...new Set(periods.filter((period) => period.view === "MONTH").map((period) => period.year_be))];
  return { years, annual_years: annualYears, monthly_years: monthlyYears, periods };
}



export async function GET(request: NextRequest) {
  try {
    await authorize();
    const params = request.nextUrl.searchParams;
    if (params.size === 1 && params.get("action") === "list_years") {
      const result = await withStockWriteTransaction(async (db) => {
        await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
        return listReportYears(db);
      });
      return NextResponse.json({ ok: true, ...result }, { headers });
    }
    const period = readQueryPeriod(params);
    const result = await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      return periodResponse(period, await readPeriod(db, period, false));
    });
    return NextResponse.json({ ok: true, ...result }, { headers });
  } catch (error) {
    return errorResponse(error, false);
  }
}

/* ---------------- POST: save additions, edits and hard deletions atomically ---------------- */

export async function POST(request: NextRequest) {
  try {
    assertTrustedAuthRequest(request, maxBodyBytes);
    assertCsrf(request);
    const user = await authorize();
    const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (contentType === "multipart/form-data") return await importMaterials(request, user);
    const { period, changes, deletedRefs, expectedRevision } = parseSave(
      await readBody(request),
    );

    const result = await withStockWriteTransaction(async (db) => {
      // The next SELECT must see the latest committed rows even when this
      // request waits behind another writer's advisory lock.
      await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
      await lockPeriod(db, period);
      const records = await readPeriod(db, period, true);
      const current = periodResponse(period, records);
      if (current.revision !== expectedRevision)
        return { kind: "stale" } as const;

      const byCode = new Map(
        records.map((entry) => [entry.row.item.code_new, entry]),
      );
      const existingTrimmedCodes = new Set(
        records.map((entry) => entry.row.item.code_new.trim()),
      );
      const inserts: StockRmRow[] = [];
      const updates: { entry: StoredRow; row: StockRmRow }[] = [];
      const deletions: StoredRow[] = [];

      for (const ref of deletedRefs) {
        const existing = byCode.get(ref);
        if (!existing) return invalid();
        deletions.push(existing);
      }

      // Validate the entire batch before writes. A missing row never implies
      // deletion, and annual snapshots cannot receive newly created rows.
      for (const row of changes) {
        const existing = byCode.get(row.item.code_new);
        if (!existing) {
          if (
            period.view !== "MONTH" ||
            row.item.code_new !== row.item.code_new.trim() ||
            existingTrimmedCodes.has(row.item.code_new) ||
            (row.item.name !== null && row.item.name !== row.item.name.trim())
          )
            return invalid();
          inserts.push(row);
          continue;
        }
        if (JSON.stringify(existing.row.item) !== JSON.stringify(row.item))
          return invalid();
        if (JSON.stringify(existing.row) !== JSON.stringify(row))
          updates.push({ entry: existing, row });
      }

      for (const entry of updates)
        await updateMaterial(db, entry.entry, entry.row);
      for (const row of inserts) await insertMaterial(db, period, row);
      for (const entry of deletions) await deleteMaterial(db, period, entry);

      const saved =
        inserts.length || updates.length || deletions.length
          ? periodResponse(period, await readPeriod(db, period, false))
          : current;
      return {
        kind: "saved",
        ...saved,
        inserted: inserts.length,
        updated: updates.length,
        deleted: deletions.length,
      } as const;
    });

    if (result.kind === "stale") {
      return NextResponse.json(
        {
          ok: false,
          code: "STOCK_RM_FF_CHANGED",
          message:
            "ข้อมูลของงวดนี้มีการเปลี่ยนแปลง กรุณาโหลดข้อมูลล่าสุดก่อนบันทึกอีกครั้ง",
        },
        { status: 409, headers },
      );
    }
    return NextResponse.json(
      {
        ok: true,
        sheet: result.sheet,
        revision: result.revision,
        inserted: result.inserted,
        updated: result.updated,
        deleted: result.deleted,
      },
      { headers },
    );
  } catch (error) {
    return errorResponse(error, true);
  }
}
