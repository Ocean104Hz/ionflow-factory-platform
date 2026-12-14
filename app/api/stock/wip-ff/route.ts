import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import {
  FactoryAuthError,
  requireFactoryModule,
} from "@/src/server/auth/auth-service.ts";
import {
  assertCsrf,
  assertTrustedAuthRequest,
  authErrorResponse,
} from "@/src/server/auth/auth-http.ts";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";
import { BackendError } from "@/src/server/database/config.ts";
import { wipSavedDateKey } from "@/src/features/wip_receiving_issuing/wip_receiving_issuing_domain.ts";
import { readConfiguredWipStockOpening } from "@/src/server/organic-documents.ts";
import {
  createWipStockRegistryItem,
  createWipStockRegistryItemWithMovements,
  parseWipRegistryCreateInput,
  parseWipRegistryCreateWithMovementsInput,
  readWipRegistryInitialMovements,
  readWipStockRegistry,
  WIP_REGISTRY_DAILY_FIELDS,
  WipRegistryError,
} from "@/src/server/stock/wip-stock-registry.ts";
import {
  calculateWipRunningBalance,
  readWipStockLedgerProjection,
  verifyWipRegistryIntegratedStock,
  type WipStockDatabaseOpening,
  type WipStockProjection,
} from "@/src/server/stock/wip-stock-service.ts";
import {
  STOCK_WIP_MONTHS,
  STOCK_WIP_MOVEMENT_FIELDS,
  STOCK_WIP_SUMMARY_FIELDS,
  blankStockWipMovement,
  blankStockWipSheet,
  blankStockWipSummary,
  isStockWipDateInMonth,
  isValidStockWipQuantity,
  stockWipPeriodKey,
  stockWipSourceSheetName,
  stockWipSupportsBioTransfer,
  validateStockWipSheet,
  type StockWipDailyEntry,
  type StockWipMovementValues,
  type StockWipPeriod,
  type StockWipRow,
  type StockWipSheet,
  type StockWipYearMonthEntry,
} from "@/src/features/stock_wip_ff/stock_wip_ff_domain";
import {
  withStockWriteTransaction,
  type StockWriteQueries,
} from "../_lib/stock-write-database.ts";

import {
  parseStockWipFfReportWorkbookExcel,
  StockWipFfExcelError,
  type StockWipFfExcelIssue,
  type StockWipFfExcelSheet,
} from "../_lib/stock-wip-ff-import-parser.ts";

const moduleKey = "stock_wip_ff";
const headers = { "Cache-Control": "no-store" };
const maxBodyBytes = 4 * 1024 * 1024;
const maxChangedRows = 2000;
const maxImportRequestBytes = 4 * 1024 * 1024;
const maxPreviewRowsPerSheet = 50;

// Activate only after both workspaces, selected-date opening API and organic
// document validation consume registry-origin daily postings as well as the
// organic ledger. Both write actions remain gated until that integration is
// verified. Never enable just the client-side button.
const registryWritesEnabled: boolean = true;

// GET ?view=REGISTRY: { ok, registry } for confirmed live WIP masters.
// POST: { action: "create_registry_item", item: WipRegistryCreateInput }.
// POST: { action: "create_registry_item_with_movements",
//         item: WipRegistryCreateWithMovementsInput } (1-31 daily entries).
// Both writes remain staged until the complete stock/document integration.
// GET: { ok, sheet, revision, live_stock } for one MONTH or YEAR snapshot
// plus the current and selected-period stock projections.
// POST: { action: "save_sheet", period, expected_revision, changes, deleted_refs?, confirm_hard_delete? }.
// A ref is the exact Code New in that period, never a cross-period master lookup.
// Manual creation is MONTH-only. Excel import can create both YEAR and MONTH.
// POST multipart: action=import_preview, file; or action=import_confirm, file, preview_token.
// Import updates matching identity within a period and never deletes omitted rows.
// Nonempty deleted_refs require confirm_hard_delete: true. Omitted rows are not deleted.
// Numeric text is kept as entered. No inventory or price formulas are applied.

function invalid(): never {
  throw new FactoryAuthError("INVALID_REQUEST", 400);
}

function invalidStored(): never {
  throw new Error("STOCK_WIP_FF_SNAPSHOT_INVALID");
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
): StockWipPeriod {
  if (
    view === "YEAR" &&
    (year === 2568 || year === 2569) &&
    month === undefined
  ) {
    return { view: "YEAR", year_be: year };
  }
  if (view === "MONTH" && year === 2569) {
    const allowed = STOCK_WIP_MONTHS.find((value) => value === month);
    if (allowed !== undefined)
      return { view: "MONTH", year_be: 2569, month: allowed };
  }
  return invalid();
}

function readQueryPeriod(params: URLSearchParams): StockWipPeriod {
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

function readBodyPeriod(value: unknown): StockWipPeriod {
  const source = record(value);
  if (source.view === "YEAR") {
    onlyFields(source, ["view", "year_be"]);
    return parsePeriod(source.view, source.year_be);
  }
  onlyFields(source, ["view", "year_be", "month"]);
  return parsePeriod(source.view, source.year_be, source.month);
}

function groupCode(period: StockWipPeriod): string {
  return period.view === "YEAR" ? "stock_wip_ff_year" : "stock_wip_ff_month";
}

function periodDate(period: StockWipPeriod): string {
  const month = period.view === "YEAR" ? 1 : period.month;
  return `${period.year_be - 543}-${String(month).padStart(2, "0")}-01`;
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
  if (!isValidStockWipQuantity(raw)) return reject();
  return raw;
}

function readMovement(
  value: unknown,
  period: StockWipPeriod,
  reject: Reject,
): StockWipMovementValues {
  const source = record(value, reject);
  onlyFields(source, STOCK_WIP_MOVEMENT_FIELDS, reject);
  const supportsBio = stockWipSupportsBioTransfer(period);
  const movement = blankStockWipMovement(supportsBio);
  for (const field of STOCK_WIP_MOVEMENT_FIELDS) {
    if (field === "transfer_bio" && !supportsBio) {
      if (source[field] !== null) return reject();
    } else {
      movement[field] = numericText(source[field], reject);
    }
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
  period: StockWipPeriod,
  reject: Reject = invalid,
): StockWipRow {
  const row = record(value, reject);
  onlyFields(row, ["item", "summary", "daily", "year_months"], reject);
  const item = record(row.item, reject);
  onlyFields(item, ["no", "code_new", "code_old", "name"], reject);
  const no = item.no;
  if (typeof no !== "number" || !Number.isSafeInteger(no) || no < 1)
    return reject();
  const codeNew = readCode(item.code_new, reject);
  const codeOld = nullableText(item.code_old, reject);
  const name = text(item.name, reject);
  if (!name.trim() || (codeOld !== null && !codeOld.trim())) return reject();

  const source = record(row.summary, reject);
  onlyFields(source, STOCK_WIP_SUMMARY_FIELDS, reject);
  const supportsBio = stockWipSupportsBioTransfer(period);
  const summary = blankStockWipSummary(supportsBio);
  for (const field of STOCK_WIP_SUMMARY_FIELDS) {
    if (field === "transfer_bio" && !supportsBio) {
      if (source[field] !== null) return reject();
    } else {
      summary[field] = numericText(source[field], reject);
    }
  }

  if (
    !Array.isArray(row.daily) ||
    row.daily.length > 31 ||
    (period.view === "YEAR" && row.daily.length !== 0)
  )
    return reject();
  const daily: StockWipDailyEntry[] = [];
  const dates = new Set<string>();
  for (const raw of row.daily as unknown[]) {
    const entry = record(raw, reject);
    onlyFields(entry, ["date", "values"], reject);
    const date = text(entry.date, reject);
    if (!isStockWipDateInMonth(date, period) || dates.has(date))
      return reject();
    dates.add(date);
    daily.push({ date, values: readMovement(entry.values, period, reject) });
  }
  daily.sort((left, right) => left.date.localeCompare(right.date));

  let yearMonths: StockWipYearMonthEntry[] | undefined;
  if (Object.hasOwn(row, "year_months")) {
    const entries = row.year_months;
    if (
      !Array.isArray(entries) ||
      entries.length > 12 ||
      (period.view === "MONTH" && entries.length !== 0)
    ) {
      return reject();
    }
    yearMonths = [];
    const months = new Set<number>();
    for (const raw of entries as unknown[]) {
      const entry = record(raw, reject);
      onlyFields(entry, ["month", "values"], reject);
      const month = STOCK_WIP_MONTHS.find((value) => value === entry.month);
      if (month === undefined || months.has(month)) return reject();
      months.add(month);
      // Annual sheets have BIO for all twelve months, unlike Jan/Feb MONTH.
      yearMonths.push({
        month,
        values: readMovement(entry.values, period, reject),
      });
    }
    yearMonths.sort((left, right) => left.month - right.month);
  }

  return {
    item: { no, code_new: codeNew, code_old: codeOld, name },
    summary,
    daily,
    ...(yearMonths === undefined ? {} : { year_months: yearMonths }),
  };
}

function assertValidSheet(sheet: StockWipSheet, reject: Reject): void {
  if (Object.keys(validateStockWipSheet(sheet)).length > 0) reject();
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
  assertValidSheet({ ...blankStockWipSheet(period), rows: changes }, invalid);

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
  row: StockWipRow;
  sourceData: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

function readStoredRow(
  raw: Record<string, unknown>,
  period: StockWipPeriod,
): StoredRow {
  const sourceData = record(raw.source_data, invalidStored);
  if (raw.source_sheet_name !== stockWipSourceSheetName(period))
    return invalidStored();
  // Preserve the source name independently of master edits.
  const row = readRow(
    {
      item: {
        no: sourceData.no,
        code_new: raw.code_new,
        code_old: raw.code_old,
        name: sourceData.item_name,
      },
      summary: sourceData.summary,
      daily: sourceData.daily,
      ...(Object.hasOwn(sourceData, "year_months")
        ? { year_months: sourceData.year_months }
        : {}),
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
    createdAt,
    updatedAt,
  };
}

async function readPeriod(
  db: StockWriteQueries,
  period: StockWipPeriod,
  lock: boolean,
): Promise<StoredRow[]> {
  const rows = await db.query(
    `SELECT
       i.id::text AS item_id,
       d.id::text AS document_id,
       l.id::text AS line_id,
       i.item_code AS code_new,
       i.legacy_code AS code_old,
       l.source_sheet_name,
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
       AND i.item_type = 'WIP'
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

function periodResponse(period: StockWipPeriod, records: StoredRow[]) {
  const sheet: StockWipSheet = {
    ...blankStockWipSheet(period),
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

function sourceDataFor(row: StockWipRow) {
  return {
    no: row.item.no,
    item_name: row.item.name,
    summary: row.summary,
    daily: row.daily,
    ...(row.year_months === undefined ? {} : { year_months: row.year_months }),
  };
}

async function insertWip(
  db: StockWriteQueries,
  period: StockWipPeriod,
  row: StockWipRow,
) {
  // Deliberately create a new master for this period. No matching by code
  // across months/years. The workbook provides no verified stock unit.
  const itemId = returnedId(
    await db.query(
      ` INSERT INTO foliar_fertilizer.m_stock_items (
       item_type, item_code, legacy_code, name, stock_unit
     ) VALUES ('WIP', $1, $2, $3, $4)
     RETURNING id::text AS id`,
      [row.item.code_new, row.item.code_old, row.item.name, ""],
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
       document_id, line_no, item_id, owner_kind, source_sheet_name, source_data
     ) VALUES ($1::bigint, 1, $2::bigint, 'COMPANY', $3, $4::json)
     RETURNING id::text AS id`,
      [
        documentId,
        itemId,
        stockWipSourceSheetName(period),
        JSON.stringify(sourceDataFor(row)),
      ],
    ),
  );
}

async function updateWip(
  db: StockWriteQueries,
  entry: StoredRow,
  row: StockWipRow,
) {
  // Never change a master, code, or row number through a snapshot edit.
  const id = returnedId(
    await db.query(
      `UPDATE foliar_fertilizer.r_stock_document_lines
     SET source_data = $2::json, updated_at = clock_timestamp()
     WHERE id = $1::bigint AND document_id = $3::bigint AND item_id = $4::bigint
       AND owner_kind = 'COMPANY'
     RETURNING id::text AS id`,
      [
        entry.lineId,
        JSON.stringify({ ...entry.sourceData, ...sourceDataFor(row) }),
        entry.documentId,
        entry.itemId,
      ],
    ),
  );
  if (id !== entry.lineId) return invalidStored();
}

class WipDeleteConflict extends Error {
  constructor() {
    super("STOCK_WIP_FF_DELETE_CONFLICT");
    this.name = "WipDeleteConflict";
  }
}

function assertWipDeletedId(
  rows: Record<string, unknown>[],
  expectedId: string,
): void {
  if (rows.length !== 1 || rows[0]?.id !== expectedId) {
    // Throw inside the transaction to roll back every change in this draft.
    throw new WipDeleteConflict();
  }
}

async function deleteWip(
  db: StockWriteQueries,
  period: StockWipPeriod,
  entry: StoredRow,
): Promise<void> {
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
       AND i.item_type = 'WIP' AND i.is_active = true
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
      stockWipSourceSheetName(period),
    ],
  );
  assertWipDeletedId(lines, entry.lineId);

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
  assertWipDeletedId(documents, entry.documentId);

  const items = await db.query(
    `DELETE FROM foliar_fertilizer.m_stock_items AS i
     WHERE i.id = $1::bigint
       AND i.item_type = 'WIP' AND i.is_active = true
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines AS l
         WHERE l.item_id = i.id
       )
     RETURNING i.id::text AS id`,
    [entry.itemId],
  );
  assertWipDeletedId(items, entry.itemId);
}

async function authorize() {
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  requireFactoryModule(user, moduleKey);
  return user;
}

function registryErrorMessage(error: WipRegistryError): string {
  switch (error.code) {
    case "WIP_REGISTRY_INVALID_INPUT":
      return "กรุณาตรวจสอบรหัสสินค้า ชื่อ หน่วยนับ วันที่ ยอดตั้งต้น และรายการรับ-จ่ายรายวัน";
    case "WIP_REGISTRY_NEGATIVE_BALANCE":
      return "ยอดคงเหลือ WIP ติดลบในบางวัน กรุณาตรวจสอบยอดตั้งต้นและยอดรับ-จ่ายตามวันที่";
    case "WIP_REGISTRY_DUPLICATE_CODE":
      return "รหัสสินค้านี้มีอยู่ในทะเบียน WIP จริงแล้ว กรุณาโหลดข้อมูลใหม่";
    case "WIP_REGISTRY_EXISTING_MASTER_CONFLICT":
      return "พบทะเบียนสินค้าที่ใช้รหัสนี้อยู่แล้ว กรุณาตรวจสอบก่อนเพิ่มรายการ";
    case "WIP_REGISTRY_ORIGINAL_OPENING_REQUIRED":
      return "ยังไม่พบยอดตั้งต้นเดิมของ Stock WIP กรุณาตรวจสอบกับผู้ดูแลระบบ";
    case "WIP_REGISTRY_BEFORE_CUTOVER":
      return "วันที่เริ่มนับสินค้าต้องไม่อยู่ก่อนวันเริ่มนับ Stock WIP";
    case "WIP_REGISTRY_EXISTING_MOVEMENTS_REQUIRE_REVIEW":
      return "พบข้อมูลรับ-จ่ายเดิมของสินค้านี้ กรุณาตรวจสอบก่อนยืนยันยอดตั้งต้น";
    case "WIP_REGISTRY_NOT_READY":
      return "ยังไม่เปิดใช้งานการเพิ่มทะเบียน WIP จริง เนื่องจากระบบรับ-จ่ายและคำนวณสต๊อกยังต้องปรับให้รองรับสินค้าใหม่";
    default:
      return "ไม่สามารถอ่านหรือบันทึกทะเบียน WIP ได้ กรุณาตรวจสอบกับผู้ดูแลระบบ";
  }
}

function errorResponse(error: unknown, writing: boolean) {
  if (error instanceof FactoryAuthError) return authErrorResponse(error);
  if (error instanceof WipRegistryError) {
    return NextResponse.json(
      {
        ok: false,
        code: error.code,
        message: registryErrorMessage(error),
      },
      { status: error.status, headers },
    );
  }
  if (error instanceof StockWipFfExcelError) {
    return NextResponse.json(
      {
        ok: false,
        code: error.code,
        message: error.message,
        sheet_name: error.sheet_name,
        source_row: error.source_row,
        cell: error.cell,
      },
      { status: error.code === "FILE_TOO_LARGE" ? 413 : 400, headers },
    );
  }
  if (error instanceof WipDeleteConflict) {
    return NextResponse.json(
      {
        ok: false,
        code: "STOCK_WIP_FF_DELETE_CONFLICT",
        message:
          "ไม่สามารถลบสินค้า WIP แบบถาวรได้ อาจมีรายการอื่นเชื่อมโยงอยู่ กรุณาตรวจสอบและโหลดข้อมูลใหม่",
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
          ? "STOCK_WIP_FF_WRITE_UNCERTAIN"
          : "STOCK_WIP_FF_UNAVAILABLE",
        message: uncertain
          ? "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดข้อมูลใหม่และตรวจสอบก่อนบันทึกซ้ำ"
          : writing
            ? "ไม่สามารถบันทึกสต็อกสินค้า WIPได้ในขณะนี้"
            : "ไม่สามารถอ่านข้อมูลสต็อกสินค้า WIPได้ในขณะนี้",
      },
      { status: 503, headers },
    );
  }
  const code = writing
    ? "STOCK_WIP_FF_SAVE_FAILED"
    : "STOCK_WIP_FF_READ_FAILED";
  console.error(code);
  return NextResponse.json(
    {
      ok: false,
      code,
      message: writing
        ? "เกิดข้อผิดพลาดในการบันทึกสต็อกสินค้า WIP"
        : "เกิดข้อผิดพลาดในการอ่านสต็อกสินค้า WIP",
    },
    { status: 500, headers },
  );
}

/* ---------------- Excel import: preview and confirm ---------------- */

// Bound the actual multipart stream, as well as the Content-Length header.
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
      if (size > maxImportRequestBytes) {
        throw new StockWipFfExcelError(
          "FILE_TOO_LARGE",
          "ขนาดคำขอนำเข้า Excel ต้องไม่เกิน 4 MiB",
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
  if (action !== "import_preview" && action !== "import_confirm") {
    return invalid();
  }
  const allowed = ["action", "file"];
  if (action === "import_confirm") allowed.push("preview_token");
  for (const key of form.keys()) {
    if (!allowed.includes(key) || form.getAll(key).length !== 1) {
      return invalid();
    }
  }
  const file = form.get("file");
  if (
    file === null ||
    typeof file === "string" ||
    !file.name.toLowerCase().endsWith(".xlsx") ||
    file.name.includes("\0") ||
    file.name.length > 255 ||
    file.size === 0 ||
    file.size >= maxImportRequestBytes
  ) {
    throw new StockWipFfExcelError(
      "INVALID_FILE",
      "กรุณาเลือกไฟล์ .xlsx ที่มีข้อมูลและขนาดน้อยกว่า 4 MiB",
    );
  }
  const previewToken = form.get("preview_token");
  if (
    action === "import_confirm" &&
    (typeof previewToken !== "string" || !/^[a-f0-9]{64}$/.test(previewToken))
  ) {
    return invalid();
  }
  return { action, file, previewToken };
}

type ImportConflict = Omit<StockWipFfExcelIssue, "severity"> & {
  severity: "error";
};

type ImportRowPlan = {
  row: StockWipRow;
  sourceRow: number;
} & (
  | { action: "insert" }
  | { action: "update" | "unchanged" | "conflict"; entry: StoredRow }
);

type ImportPeriodPlan = {
  sheet: StockWipFfExcelSheet;
  revision: string;
  rows: ImportRowPlan[];
  preserved: number;
  issues: ImportConflict[];
};

/** Plan an upsert within this period only. Never delete or rewrite identity. */
function planImportPeriod(
  sheet: StockWipFfExcelSheet,
  existing: StoredRow[],
): ImportPeriodPlan {
  const current = periodResponse(sheet.period, existing);
  const byCode = new Map(
    existing.map((entry) => [entry.row.item.code_new.trim(), entry]),
  );
  const rows: ImportRowPlan[] = [];
  const issues: ImportConflict[] = [];
  const importedCodes = new Set<string>();
  for (const [index, source] of sheet.rows.entries()) {
    // Validate the parser output again at the API's strict data boundary.
    const row = readRow(source, sheet.period);
    if (row.year_months === undefined) return invalid();
    if (sheet.period.view === "YEAR" && row.year_months.length !== 12) {
      return invalid();
    }
    const sourceRow = sheet.source_rows[index];
    if (!Number.isSafeInteger(sourceRow) || sourceRow < 1) return invalid();
    const code = row.item.code_new.trim();
    if (importedCodes.has(code)) return invalid();
    importedCodes.add(code);
    const entry = byCode.get(code);
    if (!entry) {
      rows.push({ row, sourceRow, action: "insert" });
      continue;
    }
    if (JSON.stringify(entry.row.item) !== JSON.stringify(row.item)) {
      issues.push({
        severity: "error",
        code: "IMPORT_ITEM_CONFLICT",
        sheet_name: sheet.excel_sheet_name,
        source_row: sourceRow,
        cell: `B${sourceRow}`,
        message: `รหัส ${code} มีลำดับ รหัสเดิม หรือชื่อสินค้าไม่ตรงกับทะเบียนของงวดนี้ ระบบจะไม่แก้ไขทะเบียนเดิมโดยอัตโนมัติ กรุณาตรวจสอบข้อมูลก่อนนำเข้า`,
      });
      rows.push({ row, sourceRow, action: "conflict", entry });
      continue;
    }
    // Treat an absent legacy collection as empty only when comparing monthly
    // rows. An annual import always writes its twelve actual month groups.
    const comparable = {
      ...entry.row,
      year_months: entry.row.year_months ?? [],
    };
    rows.push({
      row,
      sourceRow,
      entry,
      action:
        JSON.stringify(comparable) === JSON.stringify(row)
          ? "unchanged"
          : "update",
    });
  }
  return {
    sheet,
    revision: current.revision,
    rows,
    preserved: existing.filter(
      (entry) => !importedCodes.has(entry.row.item.code_new.trim()),
    ).length,
    issues,
  };
}

function importCounts(plan: ImportPeriodPlan) {
  return {
    row_count: plan.rows.length,
    inserted: plan.rows.filter((entry) => entry.action === "insert").length,
    updated: plan.rows.filter((entry) => entry.action === "update").length,
    unchanged: plan.rows.filter((entry) => entry.action === "unchanged").length,
    conflicts: plan.issues.length,
    preserved: plan.preserved,
    daily_count: plan.rows.reduce(
      (sum, entry) => sum + entry.row.daily.length,
      0,
    ),
    year_month_count: plan.rows.reduce(
      (sum, entry) => sum + (entry.row.year_months?.length ?? 0),
      0,
    ),
  };
}

function importTotals(plans: ImportPeriodPlan[]) {
  const counts = plans.map(importCounts);
  return {
    sheet_count: plans.length,
    row_count: counts.reduce((sum, count) => sum + count.row_count, 0),
    inserted: counts.reduce((sum, count) => sum + count.inserted, 0),
    updated: counts.reduce((sum, count) => sum + count.updated, 0),
    unchanged: counts.reduce((sum, count) => sum + count.unchanged, 0),
    conflicts: counts.reduce((sum, count) => sum + count.conflicts, 0),
    preserved: counts.reduce((sum, count) => sum + count.preserved, 0),
    daily_count: counts.reduce((sum, count) => sum + count.daily_count, 0),
    year_month_count: counts.reduce(
      (sum, count) => sum + count.year_month_count,
      0,
    ),
  };
}

function importPreviewSheet(plan: ImportPeriodPlan) {
  const { sheet } = plan;
  const rows = plan.rows.slice(0, maxPreviewRowsPerSheet).map((entry) => ({
    source_row: entry.sourceRow,
    action: entry.action,
    ...entry.row,
  }));
  return {
    period: sheet.period,
    source_sheet_name: sheet.source_sheet_name,
    excel_sheet_name: sheet.excel_sheet_name,
    report_caption: sheet.report_caption,
    period_caption: sheet.period_caption,
    supports_bio_transfer: sheet.supports_bio_transfer,
    skipped_group_rows: sheet.skipped_group_rows,
    skipped_total_rows: sheet.skipped_total_rows,
    skipped_outside_month_zero_cells: sheet.skipped_outside_month_zero_cells,
    skipped_unmapped_cells: sheet.skipped_unmapped_cells,
    ...importCounts(plan),
    preview_row_count: rows.length,
    rows,
  };
}

async function lockWipPeriod(db: StockWriteQueries, period: StockWipPeriod) {
  // Identical lock key to save_sheet, preventing concurrent manual saves.
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtext($1::text), $2::integer)",
    [
      groupCode(period),
      period.year_be * 100 + (period.view === "MONTH" ? period.month : 0),
    ],
  );
}

async function readImportPlans(
  db: StockWriteQueries,
  sheets: StockWipFfExcelSheet[],
  lock: boolean,
): Promise<ImportPeriodPlan[]> {
  // Stable lock order across overlapping workbook imports. The parser
  // returns unique periods; all locks are acquired before inspecting data.
  if (lock) {
    const ordered = [...sheets].sort((left, right) =>
      stockWipPeriodKey(left.period).localeCompare(
        stockWipPeriodKey(right.period),
      ),
    );
    for (const sheet of ordered) await lockWipPeriod(db, sheet.period);
  }
  const plans: ImportPeriodPlan[] = [];
  for (const sheet of sheets) {
    const existing = await readPeriod(db, sheet.period, lock);
    plans.push(planImportPeriod(sheet, existing));
  }
  return plans;
}

async function importWorkbook(request: NextRequest, userId: string) {
  const input = await readImportRequest(request);
  const bytes = await input.file.arrayBuffer();
  const workbook = await parseStockWipFfReportWorkbookExcel(bytes);
  const fileHash = createHash("sha256")
    .update(new Uint8Array(bytes))
    .digest("hex");

  // The token is a state fingerprint, not authorization. Confirm re-parses
  // the file and checks all period revisions under the same write locks.
  const previewToken = (plans: ImportPeriodPlan[]) =>
    createHash("sha256")
      .update(
        JSON.stringify([
          "stock-wip-ff-upsert-v1",
          userId,
          input.file.name,
          fileHash,
          workbook.report_year_be,
          plans.map((plan) => [
            stockWipPeriodKey(plan.sheet.period),
            plan.revision,
          ]),
        ]),
      )
      .digest("hex");

  if (input.action === "import_preview") {
    const plans = await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      return readImportPlans(db, workbook.sheets, false);
    });
    const totals = importTotals(plans);
    const canConfirm = totals.conflicts === 0;
    return NextResponse.json(
      {
        ok: true,
        preview: {
          file_name: input.file.name,
          report_year_be: workbook.report_year_be,
          import_mode: "upsert_preserve_existing",
          totals,
          sheets: plans.map(importPreviewSheet),
          issues: [...workbook.issues, ...plans.flatMap((plan) => plan.issues)],
          can_confirm: canConfirm,
          preview_token: canConfirm ? previewToken(plans) : null,
        },
      },
      { headers },
    );
  }

  const result = await withStockWriteTransaction(async (db) => {
    await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    const plans = await readImportPlans(db, workbook.sheets, true);
    if (previewToken(plans) !== input.previewToken) {
      return { kind: "stale" } as const;
    }
    const totals = importTotals(plans);
    if (totals.conflicts > 0) {
      return {
        kind: "conflict",
        issues: plans.flatMap((plan) => plan.issues),
      } as const;
    }

    // All sheets have been validated and locked before any data is written.
    // Only Excel import can insert annual rows. Each period keeps its own
    // item master and SNAPSHOT, even if another period has the same code.
    for (const plan of plans) {
      for (const entry of plan.rows) {
        if (entry.action === "insert") {
          await insertWip(db, plan.sheet.period, entry.row);
        } else if (entry.action === "update") {
          await updateWip(db, entry.entry, entry.row);
        }
      }
    }
    const periods = [];
    for (const plan of plans) {
      const counts = importCounts(plan);
      const saved = periodResponse(
        plan.sheet.period,
        await readPeriod(db, plan.sheet.period, false),
      );
      periods.push({
        period: plan.sheet.period,
        source_sheet_name: plan.sheet.source_sheet_name,
        revision: saved.revision,
        ...counts,
      });
    }
    return { kind: "imported", totals, periods } as const;
  });

  if (result.kind === "stale") {
    return NextResponse.json(
      {
        ok: false,
        code: "STOCK_WIP_FF_IMPORT_CHANGED",
        message:
          "ไฟล์หรือข้อมูลสต็อกเปลี่ยนไปจากที่แสดงตัวอย่าง กรุณาตรวจสอบและ Preview ใหม่",
      },
      { status: 409, headers },
    );
  }
  if (result.kind === "conflict") {
    return NextResponse.json(
      {
        ok: false,
        code: "STOCK_WIP_FF_IMPORT_CONFLICT",
        message: "ข้อมูลทะเบียนเดิมไม่ตรงกับ Excel ยังไม่มีการนำเข้าข้อมูล",
        issues: result.issues,
      },
      { status: 409, headers },
    );
  }
  return NextResponse.json(
    {
      ok: true,
      report_year_be: workbook.report_year_be,
      totals: result.totals,
      periods: result.periods,
      issues: workbook.issues,
    },
    { headers },
  );
}

/* ---------------- GET: read a monthly or annual snapshot ---------------- */

/** Live stock reports contain confirmed DB identities, never legacy placeholders. */
function withWipReportCodes(projection: WipStockProjection) {
  const usedCodes = new Set<string>();
  const stockIds = new Set<string>();
  const balances = projection.balances.flatMap((balance) => {
    if (balance.status === "OPENING_REQUIRED" && balance.stock_item_id === undefined) {
      // The service preserves these for historical forms only. No confirmed
      // registry item exists, so it must not appear in the live stock report.
      return [];
    }
    const code = balance.code_new;
    const stockId = balance.stock_item_id;
    if (
      balance.status !== "CALCULATED" ||
      !stockId || stockIds.has(stockId) || !balance.opening_date ||
      !code || code !== code.trim() || usedCodes.has(code.toUpperCase())
    ) {
      throw new Error("WIP_STOCK_PROJECTION_CODE_INVALID");
    }
    stockIds.add(stockId);
    usedCodes.add(code.toUpperCase());
    return [{ ...balance, code_new: code }];
  });
  return { ...projection, balances };
}

function previousWipPeriodDate(date: string): string {
  const previous = new Date(`${date}T00:00:00Z`);
  previous.setUTCDate(previous.getUTCDate() - 1);
  return previous.toISOString().slice(0, 10);
}

/** The two cumulative projections were read in the same read-only transaction. */
function subtractEarlierWipPeriod(
  current: WipStockProjection,
  previous: WipStockProjection | null,
  coverageStart: string,
): WipStockProjection {
  if (!previous) {
    if (current.opening_date !== coverageStart) {
      throw new Error("WIP_STOCK_INVALID_PERIOD_COVERAGE");
    }
    return current;
  }
  if (
    previous.opening_date !== current.opening_date ||
    previous.through_date !== previousWipPeriodDate(coverageStart) ||
    current.through_date < coverageStart ||
    previous.document_count > current.document_count
  ) {
    throw new Error("WIP_STOCK_INVALID_PERIOD_COVERAGE");
  }
  const previousById = new Map(
    previous.balances.map((balance) => [balance.wip_item_id, balance]),
  );
  const balances = current.balances.map((balance) => {
    const earlier = previousById.get(balance.wip_item_id);
    // An item activated within this period has no balance before the period.
    // Its own verified opening is the first balance, not a receipt or zero.
    if (!earlier) {
      if (balance.status !== "CALCULATED" || !balance.stock_item_id ||
          !balance.opening_date || balance.opening_date < coverageStart ||
          balance.opening_date > current.through_date ||
          balance.opening_balance === null || balance.closing_balance === null) {
        throw new Error("WIP_STOCK_PERIOD_ITEM_MISMATCH");
      }
      return balance;
    }
    previousById.delete(balance.wip_item_id);
    if (
      earlier.status !== balance.status ||
      earlier.opening_balance !== balance.opening_balance ||
      earlier.unit !== balance.unit ||
      earlier.stock_item_id !== balance.stock_item_id ||
      earlier.opening_date !== balance.opening_date ||
      earlier.code_new !== balance.code_new ||
      earlier.wip_name !== balance.wip_name
    ) {
      throw new Error("WIP_STOCK_PERIOD_ITEM_MISMATCH");
    }
    // Subtract each source separately, not just the combined four-field
    // total. A cumulative registry total must not leak into a later month.
    const difference = (amount: string, before: string) =>
      calculateWipRunningBalance(balance.wip_item_id, amount, [
        {
          received: "",
          issued_for_production: before,
          issued_as_product: "",
          transferred_out: "",
        },
      ]);
    const subtractMovements = (
      currentAmounts: typeof balance.movements,
      earlierAmounts: typeof balance.movements,
    ): typeof balance.movements => ({
      received: difference(currentAmounts.received, earlierAmounts.received),
      issued_for_production: difference(
        currentAmounts.issued_for_production,
        earlierAmounts.issued_for_production,
      ),
      issued_as_product: difference(
        currentAmounts.issued_as_product,
        earlierAmounts.issued_as_product,
      ),
      transferred_out: difference(
        currentAmounts.transferred_out,
        earlierAmounts.transferred_out,
      ),
    });
    const currentRegistry = balance.registry_movements;
    const earlierRegistry = earlier.registry_movements;
    const currentOrganic = balance.organic_movements;
    const earlierOrganic = earlier.organic_movements;
    if (
      (currentRegistry === undefined) !== (earlierRegistry === undefined) ||
      (currentOrganic === undefined) !== (earlierOrganic === undefined) ||
      (currentRegistry === undefined) !== (currentOrganic === undefined)
    ) {
      throw new Error("WIP_STOCK_PERIOD_MOVEMENT_SOURCE_MISMATCH");
    }
    const registryMovements = currentRegistry && earlierRegistry
      ? { ...currentRegistry }
      : undefined;
    if (registryMovements && currentRegistry && earlierRegistry) {
      for (const field of WIP_REGISTRY_DAILY_FIELDS) {
        registryMovements[field] = difference(
          currentRegistry[field],
          earlierRegistry[field],
        );
      }
    }
    return {
      ...balance,
      opening_balance: earlier.closing_balance,
      movements: subtractMovements(balance.movements, earlier.movements),
      ...(registryMovements === undefined ? {} : {
        registry_movements: registryMovements,
      }),
      ...(currentOrganic && earlierOrganic ? {
        organic_movements: subtractMovements(currentOrganic, earlierOrganic),
      } : {}),
    };
  });
  if (previousById.size !== 0) throw new Error("WIP_STOCK_PERIOD_ITEM_MISMATCH");
  return {
    opening_date: coverageStart,
    through_date: current.through_date,
    document_count: current.document_count - previous.document_count,
    balances,
  };
}

/** The selected month is a separate read model, never part of the saved sheet. */
async function readWipPeriodStock(
  period: StockWipPeriod,
  asOfDate: string,
  opening: WipStockDatabaseOpening | null,
  readProjection: (date: string) => Promise<WipStockProjection>,
) {
  const periodKey = stockWipPeriodKey(period);
  if (period.view === "YEAR") {
    return { status: "SNAPSHOT", period_key: periodKey } as const;
  }
  const start = periodDate(period);
  const end = new Date(Date.UTC(period.year_be - 543, period.month, 0))
    .toISOString()
    .slice(0, 10);
  if (start > asOfDate) {
    return { status: "FUTURE", period_key: periodKey } as const;
  }
  if (!opening) {
    return { status: "SETUP_REQUIRED", period_key: periodKey } as const;
  }
  if (end < opening.opening_date) {
    return { status: "SNAPSHOT", period_key: periodKey } as const;
  }
  const through = end < asOfDate ? end : asOfDate;
  const coverageStart =
    start > opening.opening_date ? start : opening.opening_date;
  if (coverageStart > through) {
    return { status: "NOT_STARTED", period_key: periodKey } as const;
  }
  const current = await readProjection(through);
  const previous =
    coverageStart > opening.opening_date
      ? await readProjection(previousWipPeriodDate(coverageStart))
      : null;
  const projection = subtractEarlierWipPeriod(current, previous, coverageStart);
  return {
    status: "READY",
    period_key: periodKey,
    period_start: start,
    as_of_date: through,
    projection: withWipReportCodes(projection),
  } as const;
}

/**
 * Keep the old current-stock response compatible, and provide period_stock
 * separately. Both read the same committed ledger and approved opening.
 * Never modify a SNAPSHOT or write from this GET.
 */
async function readLiveWipStock(period: StockWipPeriod) {
  const asOfDate = wipSavedDateKey(new Date().toISOString());
  const periodKey = stockWipPeriodKey(period);
  const unavailable = {
    status: "UNAVAILABLE",
    as_of_date: asOfDate,
    projection: null,
    message:
      "ไม่สามารถอ่านยอดสต๊อก WIP สะสมได้ กรุณาโหลดใหม่หรือแจ้งผู้ดูแลระบบ",
  } as const;
  let completedPeriod:
    | Awaited<ReturnType<typeof readWipPeriodStock>>
    | undefined;
  try {
    return await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const opening = await readConfiguredWipStockOpening(db);
      const cached = new Map<string, WipStockProjection>();
      async function readProjection(date: string) {
        if (!opening) throw new Error("WIP_STOCK_OPENING_REQUIRED");
        const existing = cached.get(date);
        if (existing) return existing;
        const projection = await readWipStockLedgerProjection(db, {
          ...opening,
          through_date: date,
        });
        cached.set(date, projection);
        return projection;
      }
      // A historical period remains readable even if the current ledger fails.
      const periodStock = await readWipPeriodStock(
        period,
        asOfDate,
        opening,
        readProjection,
      );
      completedPeriod = periodStock;
      const liveStock = !opening
        ? ({
            status: "SETUP_REQUIRED",
            as_of_date: asOfDate,
            projection: null,
          } as const)
        : asOfDate < opening.opening_date
          ? ({
              status: "NOT_STARTED",
              as_of_date: asOfDate,
              opening_date: opening.opening_date,
              projection: null,
            } as const)
          : ({
              status: "READY",
              as_of_date: asOfDate,
              projection: withWipReportCodes(await readProjection(asOfDate)),
            } as const);
      return { live_stock: liveStock, period_stock: periodStock };
    });
  } catch {
    console.error("WIP_STOCK_PROJECTION_READ_FAILED");
    return {
      live_stock: unavailable,
      period_stock: {
        status:
          period.view === "YEAR" || completedPeriod?.status === "SNAPSHOT"
            ? "SNAPSHOT"
            : "UNAVAILABLE",
        period_key: periodKey,
      } as const,
    };
  }
}

/** Registry reads are independent of any historical Excel period. */
async function readRegistryResponse() {
  const registry = await withStockWriteTransaction(async (db) => {
    await db.query(
      "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
    );
    return readWipStockRegistry(db);
  });
  return NextResponse.json(
    { ok: true, registry, can_create: registryWritesEnabled },
    { headers },
  );
}

/** Distinct commands prevent an opening-only save from dropping daily rows. */
function readRegistryCreateCommand(body: Record<string, unknown>, now: Date) {
  onlyFields(body, ["action", "item"]);
  if (body.action === "create_registry_item_with_movements") {
    return {
      kind: "with_movements" as const,
      input: parseWipRegistryCreateWithMovementsInput(body.item, now),
    };
  }
  if (body.action !== "create_registry_item") return invalid();
  return { kind: "opening_only" as const, input: parseWipRegistryCreateInput(body.item) };
}

/** Called only after the shared POST authorization and CSRF checks. */
async function createRegistryResponse(body: Record<string, unknown>) {
  const now = new Date();
  const command = readRegistryCreateCommand(body, now);
  if (!registryWritesEnabled) {
    throw new WipRegistryError("WIP_REGISTRY_NOT_READY", 409);
  }
  const item = await withStockWriteTransaction(async (db) => {
    await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    // Both paths hold the same WIP advisory transaction lock. Do not catch
    // verifier failures inside this callback: all writes must roll back.
    if (command.kind === "with_movements") {
      return createWipStockRegistryItemWithMovements(
        db,
        command.input,
        verifyWipRegistryIntegratedStock,
        now,
      );
    }
    const created = await createWipStockRegistryItem(db, command.input, now);
    // Opening-only registration also changes the live layout, so validate
    // the entire existing ledger before committing this new master.
    const registry = await readWipStockRegistry(db);
    const movements = await readWipRegistryInitialMovements(db, registry);
    await verifyWipRegistryIntegratedStock(db, created, movements);
    return created;
  });
  return NextResponse.json({ ok: true, item }, { status: 201, headers });
}

export async function GET(request: NextRequest) {
  try {
    await authorize();
    const params = request.nextUrl.searchParams;
    if (params.size === 1 && params.get("view") === "REGISTRY") {
      return await readRegistryResponse();
    }
    const period = readQueryPeriod(params);
    const result = await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      return periodResponse(period, await readPeriod(db, period, false));
    });
    const stockViews = await readLiveWipStock(period);
    return NextResponse.json(
      { ok: true, ...result, ...stockViews },
      { headers },
    );
  } catch (error) {
    return errorResponse(error, false);
  }
}

/* ---------------- POST: save additions, edits and hard deletions atomically ---------------- */

export async function POST(request: NextRequest) {
  try {
    const importing =
      request.headers
        .get("content-type")
        ?.split(";")[0]
        .trim()
        .toLowerCase() === "multipart/form-data";
    assertTrustedAuthRequest(
      request,
      importing ? maxImportRequestBytes : maxBodyBytes,
    );
    assertCsrf(request);
    const user = await authorize();
    if (importing) return await importWorkbook(request, String(user.id));
    const body = record(await readBody(request));
    if (
      body.action === "create_registry_item" ||
      body.action === "create_registry_item_with_movements"
    ) {
      return await createRegistryResponse(body);
    }
    const { period, changes, deletedRefs, expectedRevision } = parseSave(body);

    const result = await withStockWriteTransaction(async (db) => {
      // The next SELECT must see the latest committed rows even when this
      // request waits behind another writer's advisory lock.
      await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
      await lockWipPeriod(db, period);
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
      const inserts: StockWipRow[] = [];
      const updates: { entry: StoredRow; row: StockWipRow }[] = [];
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
            row.item.name !== row.item.name.trim() ||
            (row.item.code_old !== null &&
              row.item.code_old !== row.item.code_old.trim())
          )
            return invalid();
          inserts.push(row);
          continue;
        }
        if (JSON.stringify(existing.row.item) !== JSON.stringify(row.item))
          return invalid();
        // Older clients may omit the new field. Keep previously imported
        // annual details instead of discarding them during a summary edit.
        const nextRow: StockWipRow =
          row.year_months === undefined &&
          existing.row.year_months !== undefined
            ? { ...row, year_months: existing.row.year_months }
            : row;
        if (JSON.stringify(existing.row) !== JSON.stringify(nextRow))
          updates.push({ entry: existing, row: nextRow });
      }

      for (const entry of updates) await updateWip(db, entry.entry, entry.row);
      for (const row of inserts) await insertWip(db, period, row);
      for (const entry of deletions) await deleteWip(db, period, entry);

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
          code: "STOCK_WIP_FF_CHANGED",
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
