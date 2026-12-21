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
import {
  WIP_ADDITIONAL_ISSUE_FIELDS,
  isValidWipDate,
  wipSavedDateKey,
} from "@/src/features/wip_receiving_issuing/wip_receiving_issuing_domain.ts";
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
  type WipRegistryItem,
} from "@/src/server/stock/wip-stock-registry.ts";
import { getWipStockMappingCandidates } from "@/src/server/stock/wip-stock-mapping.ts";
import {
  calculateWipRunningBalance,
  createWipStockLedgerProjectionReader,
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
  type StockWipMovementField,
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
// plus the current, selected-period, and read-only combined stock reports.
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
    if (
      balance.status === "OPENING_REQUIRED" &&
      balance.stock_item_id === undefined
    ) {
      // The service preserves these for historical forms only. No confirmed
      // registry item exists, so it must not appear in the live stock report.
      return [];
    }
    const code = balance.code_new;
    const stockId = balance.stock_item_id;
    if (
      balance.status !== "CALCULATED" ||
      !stockId ||
      stockIds.has(stockId) ||
      !balance.opening_date ||
      !code ||
      code !== code.trim() ||
      usedCodes.has(code.toUpperCase())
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
      if (
        balance.status !== "CALCULATED" ||
        !balance.stock_item_id ||
        !balance.opening_date ||
        balance.opening_date < coverageStart ||
        balance.opening_date > current.through_date ||
        balance.opening_balance === null ||
        balance.closing_balance === null
      ) {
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
    // Subtract each source and its detailed categories separately. A
    // cumulative movement from an earlier month must not enter this period.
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
    const currentDetailed = balance.organic_detailed_movements;
    const earlierDetailed = earlier.organic_detailed_movements;
    if (
      (currentRegistry === undefined) !== (earlierRegistry === undefined) ||
      (currentOrganic === undefined) !== (earlierOrganic === undefined) ||
      (currentRegistry === undefined) !== (currentOrganic === undefined) ||
      (currentDetailed === undefined) !== (earlierDetailed === undefined) ||
      (currentDetailed === undefined) !== (currentOrganic === undefined)
    ) {
      throw new Error("WIP_STOCK_PERIOD_MOVEMENT_SOURCE_MISMATCH");
    }
    const registryMovements =
      currentRegistry && earlierRegistry ? { ...currentRegistry } : undefined;
    if (registryMovements && currentRegistry && earlierRegistry) {
      for (const field of WIP_REGISTRY_DAILY_FIELDS) {
        registryMovements[field] = difference(
          currentRegistry[field],
          earlierRegistry[field],
        );
      }
    }
    // The four original fields and the five new categories are all
    // independent cumulative counters. Subtract them field by field, including
    // the legacy unknown transfer, without assigning it to a destination.
    const organicDetailedMovements =
      currentDetailed && earlierDetailed
        ? {
            ...currentDetailed,
            ...subtractMovements(currentDetailed, earlierDetailed),
          }
        : undefined;
    if (organicDetailedMovements && currentDetailed && earlierDetailed) {
      for (const field of WIP_ADDITIONAL_ISSUE_FIELDS) {
        organicDetailedMovements[field] = difference(
          currentDetailed[field],
          earlierDetailed[field],
        );
      }
    }
    return {
      ...balance,
      opening_balance: earlier.closing_balance,
      movements: subtractMovements(balance.movements, earlier.movements),
      ...(registryMovements === undefined
        ? {}
        : {
            registry_movements: registryMovements,
          }),
      ...(currentOrganic && earlierOrganic
        ? {
            organic_movements: subtractMovements(
              currentOrganic,
              earlierOrganic,
            ),
          }
        : {}),
      ...(organicDetailedMovements === undefined
        ? {}
        : {
            organic_detailed_movements: organicDetailedMovements,
          }),
    };
  });
  if (previousById.size !== 0)
    throw new Error("WIP_STOCK_PERIOD_ITEM_MISMATCH");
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

type WipPeriodRemark = Readonly<{
  wip_item_id: string;
  document_id: string;
  document_date: string;
  remark: string;
}>;

/** Notes come from the same committed, non-deleted documents as the ledger.
 * Invalid notes do not become a zero quantity or invalidate verified balances.
 */
function collectWipPeriodRemarks(
  documents: readonly Record<string, unknown>[],
  projection: WipStockProjection,
): WipPeriodRemark[] | null {
  if (documents.length !== projection.document_count) return null;
  const items = new Map<string, (typeof projection.balances)[number]>(
    projection.balances.map((balance) => [balance.wip_item_id, balance]),
  );
  const documentIds = new Set<string>();
  const remarks: WipPeriodRemark[] = [];
  const reject = (): never => {
    throw new Error("WIP_STOCK_INVALID_REMARKS");
  };
  try {
    for (const document of documents) {
      const date = document.document_date;
      const documentId = document.document_id;
      if (
        typeof date !== "string" ||
        !isValidWipDate(date) ||
        date < projection.opening_date ||
        date > projection.through_date ||
        typeof documentId !== "string" ||
        !documentId ||
        documentIds.has(documentId)
      )
        return null;
      const payload = record(document.payload, reject);
      if (
        payload.id !== documentId ||
        payload.document_date !== date ||
        !Array.isArray(payload.rows)
      )
        return null;
      // Multiple documents may share a date. Only the same document ID
      // or the same item within one document is a duplicate.
      documentIds.add(documentId);
      const seen = new Set<string>();
      for (const raw of payload.rows as unknown[]) {
        const row = record(raw, reject);
        if (typeof row.item_id !== "string" || seen.has(row.item_id))
          return null;
        seen.add(row.item_id);
        // The projection already verified source layouts and identities.
        // Only notes of confirmed items effective on this date belong here.
        const item = items.get(row.item_id);
        if (
          !item ||
          item.status !== "CALCULATED" ||
          !item.stock_item_id ||
          !item.opening_date ||
          date < item.opening_date
        )
          continue;
        if (typeof row.remark !== "string" || row.remark.length > 2000)
          return null;
        if (row.remark.trim() !== "") {
          remarks.push({
            wip_item_id: row.item_id,
            document_id: documentId,
            document_date: date,
            remark: row.remark,
          });
        }
      }
    }
  } catch {
    return null;
  }
  // Stable sort retains the SQL creation order for notes belonging to the
  // same item and date. Edits never change that posting order.
  return remarks.sort(
    (left, right) =>
      left.document_date.localeCompare(right.document_date) ||
      left.wip_item_id.localeCompare(right.wip_item_id),
  );
}

/** Use the same repeatable-read snapshot and selected coverage as period_stock. */
async function readWipPeriodRemarks(
  db: StockWriteQueries,
  projection: WipStockProjection,
): Promise<WipPeriodRemark[] | null> {
  const documents = await db.query(
    `SELECT id::text AS document_id,
            to_char(document_date, 'YYYY-MM-DD') AS document_date,
            payload
     FROM foliar_fertilizer.organic_documents
     WHERE kind = 'wip_receiving_issuing'
       AND deleted_at IS NULL
       AND document_date >= $1::date
       AND document_date <= $2::date
     ORDER BY document_date, payload->>'created_at', id`,
    [projection.opening_date, projection.through_date],
  );
  const remarks = collectWipPeriodRemarks(documents, projection);
  if (remarks === null) return null;

  const registry = await readWipStockRegistry(db);
  const movements = await readWipRegistryInitialMovements(db, registry);

  const items = new Map<string, (typeof projection.balances)[number]>(
    projection.balances.map((balance) => [balance.wip_item_id, balance]),
  );
  const documentIds = new Set(remarks.map((entry) => entry.document_id));
  for (const entry of movements) {
    if (
      !entry.remark ||
      entry.date < projection.opening_date ||
      entry.date > projection.through_date
    )
      continue;
    const item = items.get(entry.wip_item_id);
    if (
      !item ||
      item.status !== "CALCULATED" ||
      item.stock_item_id !== entry.stock_item_id ||
      !item.opening_date ||
      entry.date < item.opening_date
    )
      return null;
    // Stable report identity for an audit row, not a stock movement document.
    const documentId = `wip-registry-remark:${entry.stock_item_id}:${entry.date}`;
    if (documentIds.has(documentId)) return null;
    documentIds.add(documentId);
    remarks.push({
      wip_item_id: entry.wip_item_id,
      document_id: documentId,
      document_date: entry.date,
      remark: entry.remark,
    });
  }
  return remarks.sort(
    (left, right) =>
      left.document_date.localeCompare(right.document_date) ||
      left.wip_item_id.localeCompare(right.wip_item_id),
  );
}

/* ---------------- Read-only historical + live report ---------------- */

type WipReportReviewReason =
  | "OPENING_REQUIRED"
  | "LEDGER_UNAVAILABLE"
  | "PERIOD_NOT_STARTED"
  | "NO_LIVE_ITEM"
  | "AMBIGUOUS_CODE"
  | "IDENTITY_MISMATCH"
  | "HISTORY_MISSING"
  | "HISTORY_DETAILS_MISSING"
  | "HISTORY_DETAILS_MISMATCH"
  | "HISTORY_OPENING_MISSING"
  | "HISTORY_BALANCE_INVALID"
  | "CUTOVER_BALANCE_MISMATCH"
  | "ACTIVATION_GAP";

type WipCombinedReportRow = Readonly<{
  row: StockWipRow;
  source: "EXCEL" | "LIVE" | "COMBINED" | "EXCEL_REFERENCE" | "LIVE_PARTIAL";
  review_reason: WipReportReviewReason | null;
  source_period_key: string | null;
  wip_item_id: string | null;
  unit: WipRegistryItem["unit"] | null;
  historical_through: string | null;
  live_from: string | null;
  /** Already deducted; never assign these amounts to an invented destination. */
  unallocated_transfer: string | null;
  unallocated_bio: string | null;
}>;

type WipCombinedReport = Readonly<{
  status:
    | "READY"
    | "REVIEW_REQUIRED"
    | "SETUP_REQUIRED"
    | "UNAVAILABLE"
    | "FUTURE"
    | "EMPTY";
  period_key: string;
  period_start: string;
  as_of_date: string;
  cutover_date: string | null;
  supports_bio_transfer: boolean;
  /** Do not present a complete ST when any row covers an incomplete period. */
  totals_ready: boolean;
  rows: readonly WipCombinedReportRow[];
  remarks: readonly WipPeriodRemark[] | null;
}>;

class WipReportReview extends Error {
  constructor(readonly reason: WipReportReviewReason) {
    super(reason);
    this.name = "WipReportReview";
  }
}

type WipReportMovementTotals = Record<StockWipMovementField, string>;
type WipReportBalance = WipStockProjection["balances"][number];

function wipReportEnd(period: StockWipPeriod): string {
  return period.view === "YEAR"
    ? `${period.year_be - 543}-12-31`
    : new Date(Date.UTC(period.year_be - 543, period.month, 0))
        .toISOString()
        .slice(0, 10);
}

/** Exact decimal arithmetic for derived reports only. Never modify source cells. */
function sumWipReportAmounts(amounts: readonly string[]): string {
  const parts = amounts.map((amount) => {
    if (!isValidStockWipQuantity(amount)) {
      throw new Error("WIP_REPORT_INVALID_AMOUNT");
    }
    const [whole, fraction = ""] = (amount.trim() || "0").split(".");
    return { whole, fraction };
  });
  const scale = parts.reduce(
    (max, part) => Math.max(max, part.fraction.length),
    0,
  );
  const sum = parts.reduce(
    (total, { whole, fraction }) =>
      total + BigInt(whole + fraction.padEnd(scale, "0")),
    BigInt(0),
  );
  const digits = sum.toString().padStart(scale + 1, "0");
  if (scale === 0) return digits;
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  return fraction
    ? `${digits.slice(0, -scale)}.${fraction}`
    : digits.slice(0, -scale);
}

function requiredWipReportAmount(value: string | null): string {
  if (value === null || !value.trim() || !isValidStockWipQuantity(value)) {
    throw new Error("WIP_REPORT_AMOUNT_REQUIRED");
  }
  return sumWipReportAmounts([value]);
}

function sumWipReportMovements(
  entries: readonly StockWipMovementValues[],
): WipReportMovementTotals {
  const fields = STOCK_WIP_MOVEMENT_FIELDS.map(
    (field) =>
      [
        field,
        // A missing BIO column contributes no recorded Excel movement. The
        // original null stays in the snapshot; the derived report retains its layout.
        sumWipReportAmounts(entries.map((entry) => entry[field] ?? "")),
      ] as const,
  );
  return Object.fromEntries(fields) as WipReportMovementTotals;
}

/** Validate the source's movement breakdown, without trusting or rewriting its closing cell. */
function verifyWipReportDetails(
  row: StockWipRow,
  entries: readonly StockWipMovementValues[],
): void {
  const totals = sumWipReportMovements(entries);
  for (const field of STOCK_WIP_MOVEMENT_FIELDS) {
    if (totals[field] !== sumWipReportAmounts([row.summary[field] ?? ""])) {
      throw new WipReportReview("HISTORY_DETAILS_MISMATCH");
    }
  }
}

function wipReportClosing(
  id: WipReportBalance["wip_item_id"],
  opening: string,
  totals: WipReportMovementTotals,
  unknownTransfer = "0",
): string {
  const outgoing = sumWipReportAmounts([
    ...STOCK_WIP_MOVEMENT_FIELDS.filter((field) => field !== "received").map(
      (field) => totals[field],
    ),
    unknownTransfer,
  ]);
  // Only arithmetic, not a posting: collapse outgoing quantities for this
  // check so cumulative old transfers and split transfers can coexist.
  return calculateWipRunningBalance(id, opening, [
    {
      received: totals.received,
      issued_for_production: outgoing,
      issued_as_product: "",
      transferred_out: "",
    },
  ]);
}

function wipReportCode(code: string): string {
  return code.trim().toUpperCase();
}

function wipReportRowsByCode(
  rows: readonly StockWipRow[],
): Map<string, StockWipRow[]> {
  const result = new Map<string, StockWipRow[]>();
  for (const row of rows) {
    const key = wipReportCode(row.item.code_new);
    const entries = result.get(key) ?? [];
    entries.push(row);
    result.set(key, entries);
  }
  return result;
}

/** Association for display only. Never reuse a per-period SNAPSHOT master ID. */
function isWipReportIdentity(row: StockWipRow, item: WipRegistryItem): boolean {
  if (row.item.code_new.trim() !== item.code_new) return false;
  if (
    row.item.code_old !== null &&
    item.code_old !== null &&
    row.item.code_old.trim() !== item.code_old.trim()
  )
    return false;
  // The existing mapping module documents the eight confirmed report-code
  // pairs. A long Excel name may differ from the abbreviated live name.
  const mapped = getWipStockMappingCandidates([]).some(
    (candidate) =>
      candidate.wip_item_id === item.wip_item_id &&
      candidate.suggested_code === item.code_new,
  );
  const normalize = (name: string) =>
    name.normalize("NFC").trim().toLocaleLowerCase("th-TH");
  return mapped || normalize(row.item.name) === normalize(item.name);
}

/** Select only the historical movements strictly BEFORE the approved cutover. */
function readWipHistoricalPrefix(
  sheet: StockWipSheet,
  row: StockWipRow,
  bridgeRows: readonly StockWipRow[],
  item: WipRegistryItem,
  balance: WipReportBalance,
  cutover: string,
): { opening: string; movements: WipReportMovementTotals } {
  if (item.opening_date !== cutover)
    throw new WipReportReview("ACTIVATION_GAP");
  if (!isWipReportIdentity(row, item))
    throw new WipReportReview("IDENTITY_MISMATCH");
  if (!row.summary.opening_balance.trim())
    throw new WipReportReview("HISTORY_OPENING_MISSING");
  const opening = requiredWipReportAmount(row.summary.opening_balance);
  const cutoverMonth = Number(cutover.slice(5, 7));
  const cutoverMonthStart = `${cutover.slice(0, 7)}-01`;
  const historicalEntries: StockWipMovementValues[] = [];
  let expectedAtMonthStart = opening;
  let monthRow: StockWipRow | undefined = row;

  if (sheet.period.view === "YEAR") {
    if (cutoverMonth > 1) {
      const months = row.year_months;
      if (
        !months ||
        months.length !== STOCK_WIP_MONTHS.length ||
        STOCK_WIP_MONTHS.some(
          (month) => !months.some((entry) => entry.month === month),
        )
      ) {
        throw new WipReportReview("HISTORY_DETAILS_MISSING");
      }
      verifyWipReportDetails(
        row,
        months.map((entry) => entry.values),
      );
      historicalEntries.push(
        ...months
          .filter((entry) => entry.month < cutoverMonth)
          .map((entry) => entry.values),
      );
      try {
        expectedAtMonthStart = wipReportClosing(
          balance.wip_item_id,
          opening,
          sumWipReportMovements(historicalEntries),
        );
      } catch {
        throw new WipReportReview("HISTORY_BALANCE_INVALID");
      }
    }
    if (cutover > cutoverMonthStart) {
      const matching = bridgeRows.filter(
        (entry) =>
          wipReportCode(entry.item.code_new) === wipReportCode(item.code_new),
      );
      if (matching.length > 1) throw new WipReportReview("AMBIGUOUS_CODE");
      monthRow = matching[0];
      if (!monthRow) throw new WipReportReview("HISTORY_MISSING");
      if (!isWipReportIdentity(monthRow, item))
        throw new WipReportReview("IDENTITY_MISMATCH");
      if (!monthRow.summary.opening_balance.trim())
        throw new WipReportReview("HISTORY_OPENING_MISSING");
      if (
        requiredWipReportAmount(monthRow.summary.opening_balance) !==
        expectedAtMonthStart
      ) {
        throw new WipReportReview("CUTOVER_BALANCE_MISMATCH");
      }
    }
  }

  // For the cutover month, check its full detail against its recorded
  // movement summary, but add only days before cutover. Later Excel days
  // (including duplicate live entries) must never enter the combined total.
  if (cutover > cutoverMonthStart && monthRow) {
    verifyWipReportDetails(
      monthRow,
      monthRow.daily.map((entry) => entry.values),
    );
    historicalEntries.push(
      ...monthRow.daily
        .filter((entry) => entry.date < cutover)
        .map((entry) => entry.values),
    );
  }
  const movements = sumWipReportMovements(historicalEntries);
  let boundary: string;
  try {
    boundary = wipReportClosing(balance.wip_item_id, opening, movements);
  } catch {
    throw new WipReportReview("HISTORY_BALANCE_INVALID");
  }
  if (boundary !== requiredWipReportAmount(balance.opening_balance)) {
    throw new WipReportReview("CUTOVER_BALANCE_MISMATCH");
  }
  return { opening, movements };
}

/** Read exact, disjoint live categories; compatibility totals are not extra issues. */
function readWipReportLiveMovements(balance: WipReportBalance): {
  totals: WipReportMovementTotals;
  unknownTransfer: string;
} {
  const registry = balance.registry_movements;
  const organic = balance.organic_detailed_movements;
  if (!registry || !organic || !balance.organic_movements) {
    throw new Error("WIP_REPORT_LIVE_DETAIL_REQUIRED");
  }
  const totals: WipReportMovementTotals = {
    received: sumWipReportAmounts([
      requiredWipReportAmount(registry.received),
      requiredWipReportAmount(organic.received),
    ]),
    used_for_production: sumWipReportAmounts([
      requiredWipReportAmount(registry.used_for_production),
      requiredWipReportAmount(organic.issued_for_production),
    ]),
    used_for_packaging: sumWipReportAmounts([
      requiredWipReportAmount(registry.used_for_packaging),
      requiredWipReportAmount(organic.issued_as_product),
    ]),
    other_issues: sumWipReportAmounts([
      requiredWipReportAmount(registry.other_issues),
      requiredWipReportAmount(organic.other_issues),
    ]),
    transfer_kan_1: sumWipReportAmounts([
      requiredWipReportAmount(registry.transfer_kan_1),
      requiredWipReportAmount(organic.transfer_kan_1),
    ]),
    transfer_kan_3: sumWipReportAmounts([
      requiredWipReportAmount(registry.transfer_kan_3),
      requiredWipReportAmount(organic.transfer_kan_3),
    ]),
    transfer_ico: sumWipReportAmounts([
      requiredWipReportAmount(registry.transfer_ico),
      requiredWipReportAmount(organic.transfer_ico),
    ]),
    transfer_bio: sumWipReportAmounts([
      requiredWipReportAmount(registry.transfer_bio),
      requiredWipReportAmount(organic.transfer_bio),
    ]),
  };
  const unknownTransfer = requiredWipReportAmount(organic.transferred_out);
  const organicTotals = balance.organic_movements;
  if (
    requiredWipReportAmount(organic.received) !==
      requiredWipReportAmount(organicTotals.received) ||
    requiredWipReportAmount(organic.issued_for_production) !==
      requiredWipReportAmount(organicTotals.issued_for_production) ||
    sumWipReportAmounts([organic.issued_as_product, organic.other_issues]) !==
      requiredWipReportAmount(organicTotals.issued_as_product) ||
    sumWipReportAmounts([
      unknownTransfer,
      organic.transfer_kan_1,
      organic.transfer_kan_3,
      organic.transfer_ico,
      organic.transfer_bio,
    ]) !== requiredWipReportAmount(organicTotals.transferred_out)
  ) {
    throw new Error("WIP_REPORT_ORGANIC_TOTAL_MISMATCH");
  }
  if (
    totals.received !== requiredWipReportAmount(balance.movements.received) ||
    totals.used_for_production !==
      requiredWipReportAmount(balance.movements.issued_for_production) ||
    sumWipReportAmounts([totals.used_for_packaging, totals.other_issues]) !==
      requiredWipReportAmount(balance.movements.issued_as_product) ||
    sumWipReportAmounts([
      totals.transfer_kan_1,
      totals.transfer_kan_3,
      totals.transfer_ico,
      totals.transfer_bio,
      unknownTransfer,
    ]) !== requiredWipReportAmount(balance.movements.transferred_out) ||
    wipReportClosing(
      balance.wip_item_id,
      requiredWipReportAmount(balance.opening_balance),
      totals,
      unknownTransfer,
    ) !== requiredWipReportAmount(balance.closing_balance)
  ) {
    throw new Error("WIP_REPORT_LIVE_TOTAL_MISMATCH");
  }
  return { totals, unknownTransfer };
}

function wipReportExcelRow(
  row: StockWipRow,
  periodKey: string,
  reason: WipReportReviewReason | null,
): WipCombinedReportRow {
  return {
    row,
    source: reason === null ? "EXCEL" : "EXCEL_REFERENCE",
    review_reason: reason,
    source_period_key: periodKey,
    wip_item_id: null,
    unit: null, // Excel snapshots have no verified unit.
    historical_through: null, // A snapshot period is not a verified count date.
    live_from: null,
    unallocated_transfer: null,
    unallocated_bio: null,
  };
}

function wipCombinedReportBase(
  sheet: StockWipSheet,
  asOfDate: string,
  cutover: string | null,
) {
  return {
    period_key: stockWipPeriodKey(sheet.period),
    period_start: periodDate(sheet.period),
    as_of_date:
      asOfDate < wipReportEnd(sheet.period)
        ? asOfDate
        : wipReportEnd(sheet.period),
    cutover_date: cutover,
    supports_bio_transfer: sheet.supports_bio_transfer,
  };
}

function wipCombinedSnapshotReport(
  sheet: StockWipSheet,
  asOfDate: string,
  cutover: string | null,
  status: WipCombinedReport["status"],
  reason: WipReportReviewReason | null,
): WipCombinedReport {
  const base = wipCombinedReportBase(sheet, asOfDate, cutover);
  const rows =
    status === "FUTURE"
      ? []
      : sheet.rows.map((row) =>
          wipReportExcelRow(row, base.period_key, reason),
        );
  return {
    ...base,
    status: status === "READY" && rows.length === 0 ? "EMPTY" : status,
    totals_ready: status === "READY" && rows.length > 0,
    rows,
    remarks: reason === null ? [] : null,
  };
}

/** Merge only when the historical prefix reaches the confirmed live opening.
 * Keep unmatched rows as explicitly labelled Excel references; never count
 * those references or a partial live period as a complete ST.
 */
function buildWipCombinedReport(
  sheet: StockWipSheet,
  bridge: StockWipSheet | null,
  projection: WipStockProjection,
  registry: readonly WipRegistryItem[],
  cutover: string,
  remarks: readonly WipPeriodRemark[] | null,
  asOfDate: string,
): WipCombinedReport {
  const base = wipCombinedReportBase(sheet, asOfDate, cutover);
  const mixed = base.period_start < cutover;
  const coverageStart = mixed ? cutover : base.period_start;
  if (
    projection.opening_date !== coverageStart ||
    projection.through_date !== base.as_of_date
  ) {
    throw new Error("WIP_REPORT_INVALID_COVERAGE");
  }
  const history = wipReportRowsByCode(sheet.rows);
  const bridgeHistory = wipReportRowsByCode(bridge?.rows ?? []);
  const registryById = new Map(
    registry.map((item) => [item.wip_item_id, item]),
  );
  const live = new Map<string, WipCombinedReportRow>();
  for (const balance of projection.balances) {
    const item = registryById.get(balance.wip_item_id);
    if (
      !item ||
      balance.status !== "CALCULATED" ||
      item.code_new !== balance.code_new ||
      item.stock_item_id !== balance.stock_item_id ||
      item.opening_date !== balance.opening_date ||
      item.unit !== balance.unit ||
      item.name !== balance.wip_name ||
      item.opening_date > projection.through_date
    ) {
      throw new Error("WIP_REPORT_LIVE_IDENTITY_MISMATCH");
    }
    const key = wipReportCode(item.code_new);
    if (live.has(key)) throw new Error("WIP_REPORT_DUPLICATE_LIVE_CODE");
    const matches = history.get(key) ?? [];
    const historical = matches.length === 1 ? matches[0] : undefined;
    const { totals, unknownTransfer } = readWipReportLiveMovements(balance);
    let opening = requiredWipReportAmount(balance.opening_balance);
    let combined = totals;
    let reason: WipReportReviewReason | null = null;
    let merged = false;
    if (matches.length > 1) {
      reason = "AMBIGUOUS_CODE";
    } else if (historical && !isWipReportIdentity(historical, item)) {
      reason = "IDENTITY_MISMATCH";
    } else if (mixed) {
      if (historical) {
        try {
          const prefix = readWipHistoricalPrefix(
            sheet,
            historical,
            bridge?.rows ?? [],
            item,
            balance,
            cutover,
          );
          const nextTotals = sumWipReportMovements([prefix.movements, totals]);
          if (
            wipReportClosing(
              balance.wip_item_id,
              prefix.opening,
              nextTotals,
              unknownTransfer,
            ) !== requiredWipReportAmount(balance.closing_balance)
          ) {
            throw new WipReportReview("CUTOVER_BALANCE_MISMATCH");
          }
          opening = prefix.opening;
          combined = nextTotals;
          merged = true;
        } catch (error) {
          if (!(error instanceof WipReportReview)) throw error;
          reason = error.reason;
        }
      } else if (item.opening_date <= cutover || bridgeHistory.has(key)) {
        // Original items without the selected historical row are not known
        // zero; a later activation with no historical row starts at its own opening.
        reason = "HISTORY_MISSING";
      }
    }
    const liveFrom =
      item.opening_date > coverageStart ? item.opening_date : coverageStart;
    const summary = {
      ...blankStockWipSummary(sheet.supports_bio_transfer),
      ...combined,
      opening_balance: opening,
      closing_balance: requiredWipReportAmount(balance.closing_balance),
      transfer_bio: sheet.supports_bio_transfer ? combined.transfer_bio : null,
    };
    live.set(key, {
      row: {
        item: {
          no: 1,
          code_new: item.code_new,
          code_old:
            item.code_old ??
            (merged ? (historical?.item.code_old ?? null) : null),
          name: balance.wip_name,
        },
        summary,
        // No verified live daily or annual detail is sent by this report.
        // Keep the original sheet's detail in the separate snapshot payload.
        daily: [],
      },
      source: merged ? "COMBINED" : reason ? "LIVE_PARTIAL" : "LIVE",
      review_reason: reason,
      source_period_key: merged || historical ? base.period_key : null,
      wip_item_id: item.wip_item_id,
      unit: item.unit,
      historical_through: merged ? previousWipPeriodDate(cutover) : null,
      live_from: liveFrom,
      unallocated_transfer: unknownTransfer,
      unallocated_bio: sheet.supports_bio_transfer
        ? "0"
        : combined.transfer_bio,
    });
  }
  const rows: WipCombinedReportRow[] = [];
  for (const [key, historicalRows] of history) {
    const current = live.get(key);
    if (current) {
      rows.push(current);
      live.delete(key);
    } else {
      rows.push(
        ...historicalRows.map((row) =>
          wipReportExcelRow(
            row,
            base.period_key,
            historicalRows.length > 1 ? "AMBIGUOUS_CODE" : "NO_LIVE_ITEM",
          ),
        ),
      );
    }
  }
  // The annual sheet and the cutover monthly sheet are independent sources.
  // Keep cutover-month-only items visible, but never sum them as annual totals.
  if (bridge) {
    for (const [key, historicalRows] of bridgeHistory) {
      if (history.has(key) || live.has(key)) continue;
      rows.push(
        ...historicalRows.map((row) =>
          wipReportExcelRow(
            row,
            stockWipPeriodKey(bridge.period),
            "HISTORY_MISSING",
          ),
        ),
      );
    }
  }
  rows.push(...live.values());
  const needsReview = rows.some((entry) => entry.review_reason !== null);
  return {
    ...base,
    status:
      rows.length === 0 ? "EMPTY" : needsReview ? "REVIEW_REQUIRED" : "READY",
    totals_ready: rows.length > 0 && !needsReview,
    rows: rows.map((entry, index) => ({
      ...entry,
      row: { ...entry.row, item: { ...entry.row.item, no: index + 1 } },
    })),
    remarks,
  };
}

/** Same read-only repeatable-read transaction as the selected snapshot and ledger. */
async function readWipCombinedReport(
  db: StockWriteQueries,
  sheet: StockWipSheet,
  asOfDate: string,
  opening: WipStockDatabaseOpening | null,
  periodStock: Awaited<ReturnType<typeof readWipPeriodStock>>,
  periodRemarks: readonly WipPeriodRemark[] | null,
  readProjection: (date: string) => Promise<WipStockProjection>,
): Promise<WipCombinedReport> {
  const { period } = sheet;
  const start = periodDate(period);
  const end = wipReportEnd(period);
  const cutover = opening?.opening_date ?? null;
  if (start > asOfDate)
    return wipCombinedSnapshotReport(sheet, asOfDate, cutover, "FUTURE", null);
  if (!opening || cutover === null) {
    return wipCombinedSnapshotReport(
      sheet,
      asOfDate,
      cutover,
      "SETUP_REQUIRED",
      "OPENING_REQUIRED",
    );
  }
  if (end < cutover)
    return wipCombinedSnapshotReport(sheet, asOfDate, cutover, "READY", null);
  const through = end < asOfDate ? end : asOfDate;
  if (through < cutover) {
    return wipCombinedSnapshotReport(
      sheet,
      asOfDate,
      cutover,
      "REVIEW_REQUIRED",
      "PERIOD_NOT_STARTED",
    );
  }
  let projection: WipStockProjection;
  let remarks = periodRemarks;
  let bridge: StockWipSheet | null = null;
  if (period.view === "MONTH") {
    if (periodStock.status !== "READY") {
      return wipCombinedSnapshotReport(
        sheet,
        asOfDate,
        cutover,
        "UNAVAILABLE",
        "LEDGER_UNAVAILABLE",
      );
    }
    projection = periodStock.projection;
  } else {
    const coverageStart = start > cutover ? start : cutover;
    const current = await readProjection(through);
    const previous =
      coverageStart > cutover
        ? await readProjection(previousWipPeriodDate(coverageStart))
        : null;
    projection = withWipReportCodes(
      subtractEarlierWipPeriod(current, previous, coverageStart),
    );
    remarks = await readWipPeriodRemarks(db, projection);
    // Only the partial cutover month needs daily Excel detail. Never add the
    // annual summary to its monthly snapshots. The remaining historical
    // months come from this annual sheet's own month groups.
    if (start < cutover && cutover.slice(8, 10) !== "01") {
      const month = STOCK_WIP_MONTHS.find(
        (value) => value === Number(cutover.slice(5, 7)),
      );
      if (period.year_be !== 2569 || month === undefined) {
        return wipCombinedSnapshotReport(
          sheet,
          asOfDate,
          cutover,
          "REVIEW_REQUIRED",
          "HISTORY_DETAILS_MISSING",
        );
      }
      const bridgePeriod: StockWipPeriod = {
        view: "MONTH",
        year_be: 2569,
        month,
      };
      bridge = periodResponse(
        bridgePeriod,
        await readPeriod(db, bridgePeriod, false),
      ).sheet;
    }
  }
  return buildWipCombinedReport(
    sheet,
    bridge,
    projection,
    opening.registry ?? [],
    cutover,
    remarks,
    asOfDate,
  );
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
  let completedSnapshot: ReturnType<typeof periodResponse> | undefined;
  let completedReport: WipCombinedReport | undefined;
  let completedViews:
    | {
        live_stock:
          | {
              status: "READY";
              as_of_date: string;
              projection: WipStockProjection;
            }
          | { status: "SETUP_REQUIRED"; as_of_date: string; projection: null }
          | {
              status: "NOT_STARTED";
              as_of_date: string;
              opening_date: string;
              projection: null;
            };
        period_stock: Awaited<ReturnType<typeof readWipPeriodStock>> & {
          remarks?: readonly WipPeriodRemark[] | null;
        };
      }
    | undefined;
  const fallbackState: { cutoverDate: string | null } = {
    cutoverDate: null,
  };
  let completedPeriod:
    | Awaited<ReturnType<typeof readWipPeriodStock>>
    | undefined;
  try {
    return await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const snapshot = periodResponse(
        period,
        await readPeriod(db, period, false),
      );
      completedSnapshot = snapshot;
      const opening = await readConfiguredWipStockOpening(db);
      fallbackState.cutoverDate = opening?.opening_date ?? null;
      // One lazy reader for this read-only, repeatable-read transaction.
      // All projection dates are at or before asOfDate. Reuse verified source
      // rows and ledger reads, never a cache from another request or writer.
      const projectionReader =
        opening && opening.opening_date <= asOfDate
          ? createWipStockLedgerProjectionReader(db, opening, asOfDate)
          : null;
      async function readProjection(date: string): Promise<WipStockProjection> {
        if (!projectionReader) throw new Error("WIP_STOCK_OPENING_REQUIRED");
        return projectionReader(date);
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
      // Preserve the established numeric and remark response first. If an
      // additional combined-report read fails, the old clients retain the
      // verified view from this same read-only database snapshot.
      const periodRemarks =
        periodStock.status === "READY"
          ? await readWipPeriodRemarks(db, periodStock.projection)
          : null;
      const periodWithRemarks =
        periodStock.status === "READY"
          ? { ...periodStock, remarks: periodRemarks }
          : periodStock;
      completedViews = {
        live_stock: liveStock,
        period_stock: periodWithRemarks,
      };
      const combinedReport = await readWipCombinedReport(
        db,
        snapshot.sheet,
        asOfDate,
        opening,
        periodStock,
        periodRemarks,
        readProjection,
      );
      completedReport = combinedReport;
      return {
        ...snapshot,
        live_stock: liveStock,
        period_stock: periodWithRemarks,
        combined_report: combinedReport,
      };
    });
  } catch (error) {
    // The selected Excel snapshot has its own revision. A failed read must
    // not turn it into a newly saved or merged snapshot. Preserve a completed
    // report, or clearly label the original snapshot as a reference.
    if (!completedSnapshot) throw error;
    console.error("WIP_STOCK_PROJECTION_READ_FAILED");
    const { cutoverDate } = fallbackState;
    const fallback =
      completedReport ??
      (cutoverDate !== null && wipReportEnd(period) < cutoverDate
        ? wipCombinedSnapshotReport(
            completedSnapshot.sheet,
            asOfDate,
            cutoverDate,
            "READY",
            null,
          )
        : wipCombinedSnapshotReport(
            completedSnapshot.sheet,
            asOfDate,
            cutoverDate,
            "UNAVAILABLE",
            "LEDGER_UNAVAILABLE",
          ));
    return {
      ...completedSnapshot,
      combined_report: fallback,
      ...(completedViews ?? {
        live_stock: unavailable,
        period_stock: {
          status:
            period.view === "YEAR" || completedPeriod?.status === "SNAPSHOT"
              ? "SNAPSHOT"
              : "UNAVAILABLE",
          period_key: periodKey,
        } as const,
      }),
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
  return {
    kind: "opening_only" as const,
    input: parseWipRegistryCreateInput(body.item),
  };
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
    const result = await readLiveWipStock(period);
    return NextResponse.json({ ok: true, ...result }, { headers });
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
