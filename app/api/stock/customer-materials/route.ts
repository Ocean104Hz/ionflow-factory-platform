import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import {
  FactoryAuthError,
  requireFactoryModule,
  requireFactoryRole,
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
  CUSTOMER_MATERIALS_DAILY_FIELDS,
  CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE,
  CUSTOMER_MATERIALS_SHEET_NAMES,
  CUSTOMER_MATERIALS_SUMMARY_FIELDS,
  blankCustomerMaterialsDaily,
  blankCustomerMaterialsSummary,
  customerMaterialsReportDaysInPeriod,
  customerMaterialsReportDocumentDate,
  customerMaterialsReportRowKey,
  customerMaterialsReportStorageGroupSuffix,
  isCustomerMaterialsCanonicalSoSheetName,
  isCustomerMaterialsReportYear,
  resolveCustomerMaterialsReportPeriod,
  isCustomerMaterialsRow,
  isCustomerMaterialsUnitReference,
  type CustomerMaterialsUnitReference,
  validateCustomerMaterialsDailyEntry,
  validateCustomerMaterialsRow,
  type CustomerMaterialsDailyEntry,
  type CustomerMaterialsRow,
  type CustomerMaterialsReportSheetName,
  type CustomerMaterialsResolvedReportPeriod,
} from "@/src/features/stock_customer_materials/stock_customer_materials_domain";
import {
  withStockWriteTransaction,
  type StockWriteQueries,
} from "../_lib/stock-write-database.ts";

import {
  CustomerMaterialsExcelError,
  parseStockCustomerMaterialsWorkbookExcel,
  parseStockCustomerMaterialsReportWorkbookExcel,
  type CustomerMaterialsExcelIssue,
  type CustomerMaterialsReportExcelRow,
  type CustomerMaterialsReportExcelSheet,
} from "../_lib/stock-customer-materials-import-parser";

import {
  CustomerMaterialsUnitMasterError,
  confirmCustomerMaterialsUnitPlan,
  lockCustomerMaterialsUnitMasters,
  readCustomerMaterialsUnitPlan,
  type CustomerMaterialsUnitPlan,
} from "../_lib/stock-customer-materials-unit-master";

const moduleKey = "stock_customer_materials";
const headers = { "Cache-Control": "no-store" };
const maxBodyBytes = 4 * 1024 * 1024;
const maxChangedRows = 2000;

// GET ?action=list_years => { ok, years }
// GET ?report_year_be=2570&sheet_name=JAN => { ok, sheet, revision }
// POST save_sheet requires the same report_year_be for the sheet and every row.
// Legacy requests without a year are restricted to the original 2569 sheets.
// Nonempty deleted_refs require explicit confirmation of permanent deletion.
// Refs are report-scoped row keys, not product codes or customer names.
// Each row owns an independent SNAPSHOT document and one line.
// Unit references use the shared settings master; no material master matching.
// No inventory calculations. Manual saves affect one period.
// Multipart POST replaces only the supported periods present in the workbook.

type Reject = () => never;
type Period = CustomerMaterialsResolvedReportPeriod;
type ReportRow = CustomerMaterialsReportExcelRow;
type ReportSheet = CustomerMaterialsReportExcelSheet;

function rowKey(row: ReportRow): string {
  return customerMaterialsReportRowKey(row, row.item);
}

// Validate common cells with the existing structural/form validators only.
// The real sheet identity and calendar are always checked independently.
function commonRow(row: ReportRow): CustomerMaterialsRow {
  return { ...row, sheet_name: "JAN" };
}

function responseRow(row: ReportRow, yearAware: boolean) {
  return {
    sheet_name: row.sheet_name,
    item: row.item,
    summary: row.summary,
    remark: row.remark,
    daily: row.daily,
    ...(yearAware ? { report_year_be: row.report_year_be } : {}),
  };
}

function invalid(): never {
  throw new FactoryAuthError("INVALID_REQUEST", 400);
}

function invalidStored(): never {
  throw new Error("STOCK_CUSTOMER_MATERIALS_SNAPSHOT_INVALID");
}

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
  if (
    typeof value !== "string" ||
    value.includes("\0") ||
    /[\uD800-\uDFFF]/u.test(value)
  ) {
    return reject();
  }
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

function requirePeriod(
  year: unknown,
  sheetName: unknown,
  reject: Reject = invalid,
): Period {
  return resolveCustomerMaterialsReportPeriod(year, sheetName) ?? reject();
}

function readPeriodRef(
  sheetName: unknown,
  year: unknown,
  yearAware: boolean,
): Period {
  if (!yearAware) {
    if (!CUSTOMER_MATERIALS_SHEET_NAMES.some((name) => name === sheetName)) {
      return invalid();
    }
    return requirePeriod(CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE, sheetName);
  }
  return requirePeriod(year, sheetName);
}

function groupCode(period: Period): string {
  return `${moduleKey}:${customerMaterialsReportStorageGroupSuffix(period)}`;
}

function periodDate(period: Period): string | null {
  return customerMaterialsReportDocumentDate(period);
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

// Structural validation preserves literal historical cells. Business validation
// for changed fields is performed against the locked database row below.
function readRow(
  input: unknown,
  period: Period,
  reject: Reject = invalid,
  legacy = false,
): ReportRow {
  const source = record(input, reject);
  onlyFields(
    source,
    ["sheet_name", "report_year_be", "item", "summary", "remark", "daily"],
    reject,
  );
  if (
    source.sheet_name !== period.sheet_name ||
    (legacy
      ? Object.hasOwn(source, "report_year_be")
      : source.report_year_be !== period.report_year_be)
  ) {
    return reject();
  }
  const value = { ...source, sheet_name: "JAN" };
  if (!isCustomerMaterialsRow(value)) return reject();

  const item = record(value.item, reject);
  onlyFields(
    item,
    [
      "id",
      "added_date",
      "so_sheet",
      "source_row",
      "sales_customer",
      "material_type",
      "code",
      "no",
      "description",
      "unit",
      "unit_ref",
    ],
    reject,
  );
  if (!Number.isSafeInteger(value.item.source_row)) return reject();
  const cleanItem: CustomerMaterialsRow["item"] = {
    ...(value.item.id !== undefined ? { id: text(value.item.id, reject) } : {}),
    ...(value.item.added_date !== undefined
      ? { added_date: nullableText(value.item.added_date, reject) }
      : {}),
    ...(value.item.so_sheet !== undefined
      ? { so_sheet: value.item.so_sheet }
      : {}),
    source_row: value.item.source_row,
    sales_customer: nullableText(value.item.sales_customer, reject),
    material_type: nullableText(value.item.material_type, reject),
    code: nullableText(value.item.code, reject),
    no: nullableText(value.item.no, reject),
    description: text(value.item.description, reject),
    unit: nullableText(value.item.unit, reject),
    ...(value.item.unit_ref !== undefined
      ? { unit_ref: cleanUnitReference(value.item.unit_ref, reject) }
      : {}),
  };
  if (cleanItem.id !== undefined && cleanItem.id !== cleanItem.id.trim())
    return reject();

  const summary = blankCustomerMaterialsSummary();
  onlyFields(
    record(value.summary, reject),
    CUSTOMER_MATERIALS_SUMMARY_FIELDS,
    reject,
  );
  for (const field of CUSTOMER_MATERIALS_SUMMARY_FIELDS) {
    summary[field] = text(value.summary[field], reject);
  }

  if (value.daily.length > 31) return reject();
  const daily: CustomerMaterialsDailyEntry[] = value.daily.map((entry) => {
    onlyFields(record(entry, reject), ["day", "values"], reject);
    onlyFields(
      record(entry.values, reject),
      CUSTOMER_MATERIALS_DAILY_FIELDS,
      reject,
    );
    const values = blankCustomerMaterialsDaily();
    for (const field of CUSTOMER_MATERIALS_DAILY_FIELDS) {
      values[field] = text(entry.values[field], reject);
    }
    return { day: entry.day, values };
  });
  daily.sort((left, right) => left.day - right.day);

  return {
    sheet_name: period.sheet_name,
    report_year_be: period.report_year_be,
    item: cleanItem,
    summary,
    remark: text(value.remark, reject),
    daily,
  };
}

function cleanUnitReference(
  value: unknown,
  reject: Reject = invalid,
): CustomerMaterialsUnitReference {
  if (!isCustomerMaterialsUnitReference(value)) return reject();
  return {
    kind: "units",
    id: value.id,
    code: value.code,
    name: value.name,
    value: value.value,
  };
}

function sameUnitReference(
  left: CustomerMaterialsUnitReference | undefined,
  right: CustomerMaterialsUnitReference | undefined,
): boolean {
  if (!left || !right) return left === right;
  return (
    left.kind === right.kind &&
    left.id === right.id &&
    left.code === right.code &&
    left.name === right.name &&
    left.value === right.value
  );
}

function rowWithUnitReference(
  row: ReportRow,
  reference: CustomerMaterialsUnitReference,
): ReportRow {
  if (row.item.unit !== reference.value) return invalidStored();
  return { ...row, item: { ...row.item, unit_ref: reference } };
}

function parseSave(value: unknown) {
  const body = record(value);
  onlyFields(body, [
    "action",
    "sheet_name",
    "report_year_be",
    "expected_revision",
    "changes",
    "deleted_refs",
    "confirm_hard_delete",
  ]);
  if (body.action !== "save_sheet") return invalid();
  const yearAware = Object.hasOwn(body, "report_year_be");
  const period = readPeriodRef(body.sheet_name, body.report_year_be, yearAware);
  const expectedRevision = text(body.expected_revision);
  if (!/^[a-f0-9]{64}$/.test(expectedRevision)) return invalid();
  if (!Array.isArray(body.changes) || body.changes.length > maxChangedRows)
    return invalid();
  const changes = (body.changes as unknown[]).map((row) =>
    readRow(row, period, invalid, !yearAware),
  );
  const seen = new Set<string>();
  for (const row of changes) {
    const key = rowKey(row);
    if (seen.has(key)) return invalid();
    seen.add(key);
  }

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
  const prefix = `customer-materials:${customerMaterialsReportStorageGroupSuffix(period)}:`;
  for (const value of rawDeleted as unknown[]) {
    const ref = text(value);
    if (!ref.startsWith(prefix) || seen.has(ref)) return invalid();
    seen.add(ref);
    deletedRefs.push(ref);
  }
  return { period, yearAware, expectedRevision, changes, deletedRefs };
}

function assertValidChange(
  period: Period,
  row: ReportRow,
  previous?: ReportRow,
): void {
  if (!previous && (row.item.source_row !== 0 || !row.item.id))
    return invalid();
  if (
    previous &&
    (row.item.id !== previous.item.id ||
      row.item.source_row !== previous.item.source_row)
  ) {
    return invalid();
  }
  const errors = validateCustomerMaterialsRow(
    commonRow(row),
    previous ? "EDIT" : "CREATE",
    previous ? commonRow(previous) : undefined,
  );
  // A historical blank description must not prevent independent count/daily
  // edits. Creating or changing a description still requires a nonblank value.
  if (previous && row.item.description === previous.item.description) {
    delete errors.description;
  }
  if (Object.keys(errors).length > 0) return invalid();

  const allowedDays = new Set(customerMaterialsReportDaysInPeriod(period));
  const oldDays = new Map(previous?.daily.map((entry) => [entry.day, entry]));
  const nextDays = new Map(row.daily.map((entry) => [entry.day, entry]));

  // Retain any original out-of-calendar source slots, even when updating a
  // different field. New or changed slots must pass the existing domain rules.
  for (const [day, entry] of oldDays) {
    if (
      !allowedDays.has(day) &&
      JSON.stringify(nextDays.get(day)) !== JSON.stringify(entry)
    ) {
      return invalid();
    }
  }
  for (const entry of row.daily) {
    if (JSON.stringify(oldDays.get(entry.day)) === JSON.stringify(entry))
      continue;
    if (
      !allowedDays.has(entry.day) ||
      Object.keys(validateCustomerMaterialsDailyEntry("JAN", entry)).length > 0
    ) {
      return invalid();
    }
    if (
      CUSTOMER_MATERIALS_DAILY_FIELDS.every(
        (field) => !entry.values[field].trim(),
      )
    ) {
      // The domain represents a cleared day by removing that entry.
      return invalid();
    }
  }
}

type StoredRow = {
  documentId: string;
  lineId: string;
  row: ReportRow;
  updatedAt: string;
};

/** Preserve historical unit snapshots; manual saves never create master rows. */
async function resolveManualUnitReferences(
  db: StockWriteQueries,
  changes: readonly ReportRow[],
  existing: ReadonlyMap<string, StoredRow>,
): Promise<ReportRow[]> {
  const prepared = changes.map((row) => {
    const previous = existing.get(rowKey(row))?.row.item;
    const submitted = row.item.unit_ref;
    if (
      previous &&
      previous.unit === row.item.unit &&
      (submitted === undefined ||
        sameUnitReference(submitted, previous.unit_ref))
    ) {
      // A legacy client may omit a reference. Never erase the stored link.
      return {
        row: previous.unit_ref
          ? rowWithUnitReference(row, previous.unit_ref)
          : row,
        resolve: false,
      };
    }
    return { row, resolve: true };
  });
  const pending = prepared.filter((entry) => entry.resolve);
  if (pending.length === 0) return prepared.map(({ row }) => row);

  // Caller has acquired the shared master lock before the period lock.
  const plan = await readCustomerMaterialsUnitPlan(
    db,
    pending.map(({ row }) => row.item.unit),
  );
  const references = new Map<string, CustomerMaterialsUnitReference>();
  for (const entry of plan.entries) {
    if (entry.action !== "reuse") {
      throw new CustomerMaterialsUnitMasterError(
        "UNIT_INVALID",
        `ไม่พบหน่วยนับ ${entry.name} ใน Master กรุณาเลือกหน่วยนับจากข้อมูลตั้งค่า`,
      );
    }
    for (const literal of entry.source_units) {
      references.set(literal, {
        kind: "units",
        id: entry.master_id,
        code: entry.code,
        name: entry.name,
        value: literal,
      });
    }
  }
  return prepared.map(({ row, resolve }) => {
    if (!resolve) return row;
    const reference = references.get(row.item.unit ?? "");
    if (!reference) return invalidStored();
    if (row.item.unit_ref && !sameUnitReference(row.item.unit_ref, reference)) {
      throw new CustomerMaterialsUnitMasterError(
        "UNIT_PLAN_STALE",
        "ข้อมูลหน่วยนับไม่ตรงกับ Master ปัจจุบัน กรุณาโหลดข้อมูลใหม่และเลือกอีกครั้ง",
      );
    }
    return rowWithUnitReference(row, reference);
  });
}

function sourceDataFor(row: ReportRow) {
  return { item: row.item, summary: row.summary, daily: row.daily };
}

function readStoredRow(
  raw: Record<string, unknown>,
  period: Period,
): StoredRow {
  if (
    raw.source_sheet_name !== period.sheet_name ||
    raw.owner_kind !== "UNKNOWN" ||
    raw.item_id !== null ||
    raw.owner_customer_id !== null ||
    raw.customer_id !== null
  )
    return invalidStored();
  const source = record(raw.source_data, invalidStored);
  const row = readRow(
    {
      sheet_name: period.sheet_name,
      report_year_be: period.report_year_be,
      item: source.item,
      summary: source.summary,
      daily: source.daily,
      remark: raw.remark,
    },
    period,
    invalidStored,
  );
  const updatedAt = text(raw.updated_at, invalidStored);
  if (!Number.isFinite(Date.parse(updatedAt))) return invalidStored();
  return {
    documentId: databaseId(raw.document_id),
    lineId: databaseId(raw.line_id),
    row,
    updatedAt,
  };
}

async function readPeriod(
  db: StockWriteQueries,
  period: Period,
  lock: boolean,
): Promise<StoredRow[]> {
  const rows = await db.query(
    `SELECT
       d.id::text AS document_id,
       l.id::text AS line_id,
       d.customer_id::text AS customer_id,
       l.item_id::text AS item_id,
       l.owner_customer_id::text AS owner_customer_id,
       l.owner_kind,
       l.source_sheet_name,
       l.source_data,
       COALESCE(l.note, '') AS remark,
       to_char(l.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at
     FROM foliar_fertilizer.m_stock_documents d
     JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
     WHERE d.document_type = 'SNAPSHOT'
       AND d.source_group_code = $1
       AND d.document_date IS NOT DISTINCT FROM $2::date
       AND d.status = 'CONFIRMED'
     ORDER BY l.id${lock ? " FOR UPDATE OF d, l" : ""}`,
    [groupCode(period), periodDate(period)],
  );
  const records = rows.map((row) => readStoredRow(row, period));
  const documentIds = new Set<string>();
  const lineIds = new Set<string>();
  const rowKeys = new Set<string>();
  for (const entry of records) {
    const key = rowKey(entry.row);
    if (
      documentIds.has(entry.documentId) ||
      lineIds.has(entry.lineId) ||
      rowKeys.has(key)
    ) {
      return invalidStored();
    }
    documentIds.add(entry.documentId);
    lineIds.add(entry.lineId);
    rowKeys.add(key);
  }
  return records;
}

function periodResponse(
  period: Period,
  records: StoredRow[],
  yearAware: boolean,
) {
  const sheet = {
    name: period.sheet_name,
    report_caption: "วัสดุคงเหลือลูกค้า",
    period_caption: "",
    rows: records.map((entry) => responseRow(entry.row, yearAware)),
    ...(yearAware ? { report_year_be: period.report_year_be } : {}),
  };
  // Retain the exact original revision serialization for legacy snapshots.
  // Other years are already isolated by the storage group and document date.
  const revision = sha256(
    JSON.stringify([
      groupCode(period),
      periodDate(period),
      records.map((entry) => [
        entry.documentId,
        entry.lineId,
        entry.updatedAt,
        responseRow(entry.row, false),
      ]),
    ]),
  );
  return { sheet, revision };
}

async function insertMaterial(
  db: StockWriteQueries,
  period: Period,
  row: ReportRow,
) {
  // A free-text sales/customer cell and SO group cannot establish ownership.
  // Both master IDs remain NULL; no fake item_type or customer is created.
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
       document_id, line_no, item_id, owner_kind, owner_customer_id,
       source_sheet_name, source_data, note
     ) VALUES ($1::bigint, 1, NULL, 'UNKNOWN', NULL, $2, $3::json, $4)
     RETURNING id::text AS id`,
      [
        documentId,
        period.sheet_name,
        JSON.stringify(sourceDataFor(row)),
        row.remark,
      ],
    ),
  );
}

async function updateMaterial(
  db: StockWriteQueries,
  period: Period,
  entry: StoredRow,
  row: ReportRow,
): Promise<void> {
  const id = returnedId(
    await db.query(
      `UPDATE foliar_fertilizer.r_stock_document_lines AS l
     SET source_data = $3::json, note = $4, updated_at = clock_timestamp()
     FROM foliar_fertilizer.m_stock_documents d
     WHERE l.id = $1::bigint AND l.document_id = $2::bigint AND d.id = l.document_id
       AND d.document_type = 'SNAPSHOT' AND d.status = 'CONFIRMED'
       AND d.source_group_code = $5 AND d.document_date IS NOT DISTINCT FROM $6::date
       AND d.customer_id IS NULL AND l.item_id IS NULL
       AND l.owner_kind = 'UNKNOWN' AND l.owner_customer_id IS NULL
       AND l.source_sheet_name = $7
     RETURNING l.id::text AS id`,
      [
        entry.lineId,
        entry.documentId,
        JSON.stringify(sourceDataFor(row)),
        row.remark,
        groupCode(period),
        periodDate(period),
        period.sheet_name,
      ],
    ),
  );
  if (id !== entry.lineId) return invalidStored();
}

class MaterialDeleteConflict extends Error {
  constructor() {
    super("STOCK_CUSTOMER_MATERIALS_DELETE_CONFLICT");
    this.name = "MaterialDeleteConflict";
  }
}

// readPeriod(..., true) locks the snapshot header and line before this call.
// Keep deletion scoped to the selected sheet and its independent snapshot.
async function deleteMaterial(
  db: StockWriteQueries,
  period: Period,
  entry: StoredRow,
): Promise<void> {
  const deletedLines = await db.query(
    `DELETE FROM foliar_fertilizer.r_stock_document_lines AS l
     USING foliar_fertilizer.m_stock_documents AS d
     WHERE l.id = $1::bigint AND l.document_id = $2::bigint
       AND d.id = l.document_id
       AND d.document_type = 'SNAPSHOT' AND d.status = 'CONFIRMED'
       AND d.source_group_code = $3
       AND d.document_date IS NOT DISTINCT FROM $4::date
       AND d.customer_id IS NULL AND l.item_id IS NULL
       AND l.owner_kind = 'UNKNOWN' AND l.owner_customer_id IS NULL
       AND l.source_sheet_name = $5
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines AS other
         WHERE other.document_id = d.id AND other.id <> l.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines AS dependent
         WHERE dependent.source_line_id = l.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.m_stock_documents AS dependent
         WHERE dependent.reference_document_id = d.id
       )
     RETURNING l.id::text AS id`,
    [
      entry.lineId,
      entry.documentId,
      groupCode(period),
      periodDate(period),
      period.sheet_name,
    ],
  );
  if (deletedLines.length !== 1 || deletedLines[0]?.id !== entry.lineId) {
    throw new MaterialDeleteConflict();
  }

  const deletedDocuments = await db.query(
    `DELETE FROM foliar_fertilizer.m_stock_documents AS d
     WHERE d.id = $1::bigint AND d.document_type = 'SNAPSHOT'
       AND d.status = 'CONFIRMED' AND d.customer_id IS NULL
       AND d.source_group_code = $2
       AND d.document_date IS NOT DISTINCT FROM $3::date
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines AS l
         WHERE l.document_id = d.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.m_stock_documents AS dependent
         WHERE dependent.reference_document_id = d.id
       )
     RETURNING d.id::text AS id`,
    [entry.documentId, groupCode(period), periodDate(period)],
  );
  if (
    deletedDocuments.length !== 1 ||
    deletedDocuments[0]?.id !== entry.documentId
  ) {
    // Throw to roll back the line deletion and every other draft write.
    throw new MaterialDeleteConflict();
  }
}

/* ---------------- Excel import ---------------- */

const maxImportRequestBytes = 4 * 1024 * 1024;
const maxFileNameLength = 255;
const batchSize = 200;
const legacyImportScope = "replace_workbook_sheets";
const reportImportScope = "replace_report_year_workbook_sheets";
const previewVersion = "replace-customer-materials-report-workbook-v3-units";

function invalidImportState(): never {
  throw new Error("STOCK_CUSTOMER_MATERIALS_IMPORT_STATE_INVALID");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDatabaseText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !/[\uD800-\uDFFF]/u.test(value)
  );
}

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function importError(code: string, message: string, status = 400) {
  return NextResponse.json({ ok: false, code, message }, { status, headers });
}

// Bound the actual multipart stream, including its headers and boundary.
async function readImportForm(request: NextRequest): Promise<FormData> {
  const contentType = request.headers.get("content-type");
  if (
    !contentType ||
    contentType.split(";")[0].trim().toLowerCase() !== "multipart/form-data" ||
    !request.body
  ) {
    return invalid();
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxImportRequestBytes) {
        throw new CustomerMaterialsExcelError(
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
  const importScope = form.get("import_scope");
  if (importScope !== legacyImportScope && importScope !== reportImportScope) {
    throw new CustomerMaterialsExcelError(
      "IMPORT_SCOPE_REQUIRED",
      "กรุณาใช้หน้าต่างนำเข้า Excel รุ่นที่รองรับการแทนที่วัสดุทุกชีตที่มีในไฟล์",
    );
  }
  const allowed = ["action", "file", "import_scope"];
  const yearAware = importScope === reportImportScope;
  if (action === "import_confirm") {
    allowed.push("preview_token");
    if (yearAware) allowed.push("report_year_be");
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
    !isDatabaseText(file.name) ||
    !file.name.toLowerCase().endsWith(".xlsx") ||
    file.name.length > maxFileNameLength ||
    file.size === 0 ||
    file.size >= maxImportRequestBytes
  ) {
    return invalid();
  }
  const token = form.get("preview_token");
  if (action === "import_confirm" && !isSha256(token)) return invalid();
  const rawYear = form.get("report_year_be");
  let expectedYear: number | null = null;
  if (yearAware && action === "import_confirm") {
    if (typeof rawYear !== "string" || !/^\d{4}$/.test(rawYear)) {
      return invalid();
    }
    expectedYear = Number(rawYear);
    if (!isCustomerMaterialsReportYear(expectedYear)) return invalid();
  }
  return {
    action,
    importScope,
    yearAware,
    expectedYear,
    file,
    previewToken: typeof token === "string" ? token : null,
  };
}

/* ---------------- Source data validation ---------------- */

// Preserve literal Excel values. Do not run the manual CREATE form rules
// on source rows, because source rows have no local ID or required SO/date.
// Stored snapshots may still contain legacy SO codes; only new imports are
// restricted to canonical groups by validateImportedRows below.
function isSafeSourceRow(row: unknown, period: Period): row is ReportRow {
  if (
    !isRecord(row) ||
    row.sheet_name !== period.sheet_name ||
    row.report_year_be !== period.report_year_be
  ) {
    return false;
  }
  const common = { ...row, sheet_name: "JAN" };
  if (!isCustomerMaterialsRow(common)) return false;
  return (
    Number.isSafeInteger(common.item.source_row) &&
    Object.entries(common.item).every(([field, value]) =>
      field === "unit_ref"
        ? isCustomerMaterialsUnitReference(value)
        : value === null || typeof value === "number" || isDatabaseText(value),
    ) &&
    Object.values(common.summary).every(isDatabaseText) &&
    isDatabaseText(common.remark) &&
    common.daily.every((entry) =>
      Object.values(entry.values).every(isDatabaseText),
    )
  );
}

function validateImportedRows(
  period: Period,
  rows: readonly ReportRow[],
): void {
  if (rows.length === 0) {
    throw new CustomerMaterialsExcelError(
      "EMPTY_SHEET",
      "ไม่พบรายการวัสดุ ระบบจะไม่แทนที่ข้อมูลเดิมด้วยไฟล์ว่าง",
      undefined,
      period.sheet_name,
    );
  }
  const seen = new Set<string>();
  for (const row of rows) {
    if (
      !isSafeSourceRow(row, period) ||
      row.sheet_name !== period.sheet_name ||
      row.item.id !== undefined ||
      row.item.unit_ref !== undefined ||
      row.item.source_row < 6 ||
      (row.item.added_date !== null && row.item.added_date !== undefined) ||
      (row.item.so_sheet !== null &&
        row.item.so_sheet !== undefined &&
        !isCustomerMaterialsCanonicalSoSheetName(row.item.so_sheet)) ||
      !row.item.description.trim() ||
      !row.item.unit?.trim()
    ) {
      throw new CustomerMaterialsExcelError(
        "INVALID_IMPORT_ROW",
        "โครงสร้างรายการวัสดุจาก Excel ไม่ถูกต้อง",
        undefined,
        period.sheet_name,
      );
    }
    const key = rowKey(row);
    if (seen.has(key)) {
      throw new CustomerMaterialsExcelError(
        "DUPLICATE_SOURCE_ROW",
        "พบรหัสอ้างอิงแถว Excel ซ้ำ",
        `E${row.item.source_row}`,
        period.sheet_name,
      );
    }
    seen.add(key);
  }
}

/* ---------------- Selected-period replacement state ---------------- */

type ReplaceState = {
  documentIds: string[];
  rowKeys: string[];
  unitReferences: Map<string, CustomerMaterialsUnitReference>;
  soSheets: Map<string, ReportRow["item"]["so_sheet"]>;
  rowCount: number;
  blocked: boolean;
  fingerprint: string;
};

async function lockPeriod(
  db: StockWriteQueries,
  period: Period,
): Promise<void> {
  // The original save_sheet API uses precisely the same advisory lock.
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtext($1::text), $2::integer)",
    [
      period.report_year_be === CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE
        ? moduleKey
        : `${moduleKey}:${period.report_year_be}`,
      period.month ?? 0,
    ],
  );
}

async function readReplaceState(
  db: StockWriteQueries,
  period: Period,
  lock: boolean,
): Promise<ReplaceState> {
  const scope = [groupCode(period), periodDate(period)];
  // Read headers independently, so a confirmed snapshot with no line is not
  // silently ignored. Preview uses a single read-only repeatable-read snapshot.
  const documents = await db.query(
    `SELECT d.id::text AS id, d.customer_id::text AS customer_id,
       md5(to_jsonb(d)::text) AS fingerprint
     FROM foliar_fertilizer.m_stock_documents d
     WHERE d.document_type = 'SNAPSHOT'
       AND d.source_group_code = $1
       AND d.document_date IS NOT DISTINCT FROM $2::date
       AND d.status = 'CONFIRMED'
     ORDER BY d.id${lock ? " FOR UPDATE OF d" : ""}`,
    scope,
  );
  const lines = await db.query(
    `SELECT d.id::text AS document_id, l.id::text AS line_id,
       l.line_no, l.item_id::text AS item_id,
       l.owner_kind, l.owner_customer_id::text AS owner_customer_id,
       l.source_sheet_name, l.source_data, COALESCE(l.note, '') AS remark,
       md5(to_jsonb(l)::text) AS fingerprint
     FROM foliar_fertilizer.m_stock_documents d
     JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
     WHERE d.document_type = 'SNAPSHOT'
       AND d.source_group_code = $1
       AND d.document_date IS NOT DISTINCT FROM $2::date
       AND d.status = 'CONFIRMED'
     ORDER BY d.id, l.id${lock ? " FOR UPDATE OF l" : ""}`,
    scope,
  );

  const documentIds = new Set<string>();
  const lineIds = new Set<string>();
  const rowKeys = new Set<string>();
  const unitReferences = new Map<string, CustomerMaterialsUnitReference>();
  const soSheets = new Map<string, ReportRow["item"]["so_sheet"]>();
  const documentsWithLines = new Set<string>();
  let blocked = false;
  for (const document of documents) {
    const id = databaseId(document.id);
    if (documentIds.has(id)) return invalidImportState();
    documentIds.add(id);
    if (document.customer_id !== null) blocked = true;
    if (
      typeof document.fingerprint !== "string" ||
      !/^[a-f0-9]{32}$/.test(document.fingerprint)
    ) {
      return invalidImportState();
    }
  }
  for (const line of lines) {
    const documentId = databaseId(line.document_id);
    const lineId = databaseId(line.line_id);
    if (
      !documentIds.has(documentId) ||
      lineIds.has(lineId) ||
      typeof line.fingerprint !== "string" ||
      !/^[a-f0-9]{32}$/.test(line.fingerprint)
    ) {
      return invalidImportState();
    }
    lineIds.add(lineId);
    if (
      documentsWithLines.has(documentId) ||
      line.line_no !== 1 ||
      line.item_id !== null ||
      line.owner_kind !== "UNKNOWN" ||
      line.owner_customer_id !== null ||
      line.source_sheet_name !== period.sheet_name ||
      !isRecord(line.source_data)
    ) {
      blocked = true;
    }
    documentsWithLines.add(documentId);
    if (!isRecord(line.source_data)) continue;
    const row = {
      sheet_name: period.sheet_name,
      report_year_be: period.report_year_be,
      item: line.source_data.item,
      summary: line.source_data.summary,
      daily: line.source_data.daily,
      remark: line.remark,
    };
    if (!isSafeSourceRow(row, period)) {
      blocked = true;
      continue;
    }
    const key = rowKey(row);
    if (rowKeys.has(key)) blocked = true;
    rowKeys.add(key);
    soSheets.set(key, row.item.so_sheet);
    if (row.item.unit_ref) unitReferences.set(key, row.item.unit_ref);
  }
  if (documentsWithLines.size !== documentIds.size) blocked = true;

  return {
    documentIds: [...documentIds],
    rowKeys: [...rowKeys],
    unitReferences,
    soSheets,
    rowCount: lines.length,
    blocked,
    fingerprint: sha256(JSON.stringify([documents, lines])),
  };
}

function sameIds(
  expected: readonly string[],
  actual: readonly string[],
): boolean {
  const actualIds = new Set(actual);
  return (
    actual.length === expected.length &&
    actualIds.size === expected.length &&
    expected.every((id) => actualIds.has(id))
  );
}

/* ---------------- Atomic replacement ---------------- */

async function cancelSnapshots(
  db: StockWriteQueries,
  period: Period,
  state: ReplaceState,
): Promise<void> {
  if (state.blocked) return invalidImportState();
  if (state.documentIds.length === 0) return;

  // Preserve the historical documents and lines. Do not delete any records.
  // Only one-line, independent customer-materials snapshots can be cancelled.
  const rows = await db.query(
    `UPDATE foliar_fertilizer.m_stock_documents d
     SET status = 'CANCELLED', updated_at = clock_timestamp()
     WHERE d.id = ANY(string_to_array($1, ',')::bigint[])
       AND d.document_type = 'SNAPSHOT'
       AND d.source_group_code = $2
       AND d.document_date IS NOT DISTINCT FROM $3::date
       AND d.status = 'CONFIRMED' AND d.customer_id IS NULL
       AND EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines l
         WHERE l.document_id = d.id AND l.line_no = 1
           AND l.item_id IS NULL AND l.owner_kind = 'UNKNOWN'
           AND l.owner_customer_id IS NULL AND l.source_sheet_name = $4
       )
       AND NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines l
         WHERE l.document_id = d.id AND l.line_no <> 1
       )
     RETURNING d.id::text AS id`,
    [
      state.documentIds.join(","),
      groupCode(period),
      periodDate(period),
      period.sheet_name,
    ],
  );
  if (
    !sameIds(
      state.documentIds,
      rows.map((row) => databaseId(row.id)),
    )
  ) {
    return invalidImportState();
  }
}

async function insertMaterials(
  db: StockWriteQueries,
  period: Period,
  fileName: string,
  rows: readonly ReportRow[],
): Promise<string[]> {
  const insertedDocumentIds: string[] = [];
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const batch = rows.slice(offset, offset + batchSize);
    // Each material still owns one SNAPSHOT header and one line. Batching
    // avoids two database round trips per material on large worksheets.
    const documents = await db.query(
      `INSERT INTO foliar_fertilizer.m_stock_documents (
         document_type, document_date, source_group_code, status
       )
       SELECT 'SNAPSHOT', $1::date, $2, 'CONFIRMED'
       FROM generate_series(1, $3::integer)
       RETURNING id::text AS id`,
      [periodDate(period), groupCode(period), batch.length],
    );
    const ids = documents.map((document) => databaseId(document.id));
    if (ids.length !== batch.length || new Set(ids).size !== batch.length) {
      return invalidImportState();
    }
    // The new headers are identical apart from generated IDs; pairing them
    // with source rows does not rely on the RETURNING order.
    const input = batch.map((row, index) => ({
      document_id: ids[index],
      source_row: row.item.source_row,
      source_cell_range: `A${row.item.source_row}:EJ${row.item.source_row}`,
      source_data: sourceDataFor(row),
      note: row.remark,
    }));
    const lines = await db.query(
      `INSERT INTO foliar_fertilizer.r_stock_document_lines (
         document_id, line_no, item_id, owner_kind, owner_customer_id,
         source_file_name, source_sheet_name, source_cell_range, source_data, note
       )
       SELECT i.document_id::bigint, 1, NULL, 'UNKNOWN', NULL,
         $1, $2, i.source_cell_range, i.source_data, i.note
       FROM json_to_recordset($3::json) AS i(
         document_id text, source_row integer, source_cell_range text,
         source_data json, note text
       )
       ORDER BY i.source_row
       RETURNING id::text AS id, document_id::text AS document_id`,
      [fileName, period.sheet_name, JSON.stringify(input)],
    );
    const lineIds = lines.map((line) => databaseId(line.id));
    if (
      !sameIds(
        ids,
        lines.map((line) => databaseId(line.document_id)),
      ) ||
      new Set(lineIds).size !== batch.length
    ) {
      return invalidImportState();
    }
    insertedDocumentIds.push(...ids);
  }
  return insertedDocumentIds;
}

/* ---------------- Workbook validation and replacement state ---------------- */

type WorkbookSheet = { sheet: ReportSheet; period: Period };
type WorkbookSheetState = WorkbookSheet & { state: ReplaceState };

function validateWorkbookSheets(
  reportYearBe: number,
  sheets: readonly ReportSheet[],
): WorkbookSheet[] {
  if (
    !isCustomerMaterialsReportYear(reportYearBe) ||
    sheets.length === 0 ||
    sheets.length > 13
  ) {
    throw new CustomerMaterialsExcelError(
      "INVALID_PERIOD",
      "งวดรายงานไม่ถูกต้อง",
    );
  }
  const seen = new Set<CustomerMaterialsReportSheetName>();
  const scoped: WorkbookSheet[] = [];
  for (const sheet of sheets) {
    const period = resolveCustomerMaterialsReportPeriod(
      reportYearBe,
      sheet.name,
    );
    if (!period || sheet.report_year_be !== reportYearBe) {
      throw new CustomerMaterialsExcelError(
        "PERIOD_MISMATCH",
        "ปีและชื่อชีตไม่ตรงกัน",
        undefined,
        sheet.name,
      );
    }
    if (seen.has(sheet.name)) {
      throw new CustomerMaterialsExcelError(
        "DUPLICATE_SHEET",
        `พบชีต ${sheet.name} ซ้ำ`,
        undefined,
        sheet.name,
      );
    }
    seen.add(sheet.name);
    validateImportedRows(period, sheet.rows);
    scoped.push({ sheet, period });
  }
  // Every writer locks carryover, JAN ... DEC in the same order.
  return scoped.sort((a, b) => (a.period.month ?? 0) - (b.period.month ?? 0));
}

async function readWorkbookReplaceState(
  db: StockWriteQueries,
  sheets: readonly WorkbookSheet[],
  lock: boolean,
): Promise<WorkbookSheetState[]> {
  if (lock) {
    for (const { period } of sheets) await lockPeriod(db, period);
  }
  const states: WorkbookSheetState[] = [];
  for (const scoped of sheets) {
    states.push({
      ...scoped,
      state: await readReplaceState(db, scoped.period, lock),
    });
  }
  return states;
}

function workbookPreviewIssues(
  parserIssues: readonly CustomerMaterialsExcelIssue[],
  states: readonly WorkbookSheetState[],
): CustomerMaterialsExcelIssue[] {
  const issues: CustomerMaterialsExcelIssue[] = [...parserIssues];
  for (const { sheet, period, state } of states) {
    issues.push({
      severity: "warning",
      code: "PERIOD_WILL_BE_REPLACED",
      message: `[${period.report_year_be} ${sheet.name}] การยืนยันจะแทนที่วัสดุเดิม ${state.rowCount} รายการในงวดนี้ รวมถึงรายการที่เพิ่มหรือแก้ไขด้วยตนเอง ด้วย Excel ล่าสุด ${sheet.rows.length} รายการ`,
      sheet_name: sheet.name,
    });
    if (state.blocked) {
      issues.push({
        severity: "error",
        code: "IMPORT_SCOPE_INVALID",
        message:
          "พบเอกสารวัสดุที่มีโครงสร้างไม่ตรงกับขอบเขตงวดนี้ จึงไม่สามารถแทนที่โดยอัตโนมัติได้",
        sheet_name: sheet.name,
      });
    }
  }
  return issues;
}

/* ---------------- Workbook preview / confirm ---------------- */

function unitPlanIssues(
  plan: CustomerMaterialsUnitPlan,
  user: AuthenticatedFactoryUser,
): CustomerMaterialsExcelIssue[] {
  const missing = plan.entries.filter((entry) => entry.action === "create");
  const issues: CustomerMaterialsExcelIssue[] = missing.map((entry) => ({
    severity: "warning",
    code: "UNIT_WILL_BE_CREATED",
    message: `เมื่อยืนยันนำเข้า ระบบจะสร้าง Master หน่วยนับ ${entry.name} (${entry.code})`,
  }));
  if (missing.length > 0 && !user.roles.includes("factory_admin")) {
    issues.push({
      severity: "error",
      code: "UNIT_CREATE_PERMISSION_REQUIRED",
      message:
        "พบหน่วยนับใหม่ ต้องให้ผู้ดูแลโรงงาน (factory_admin) ยืนยันนำเข้าเพื่อสร้าง Master",
    });
  }
  return issues;
}

async function importMaterials(
  request: NextRequest,
  user: AuthenticatedFactoryUser,
) {
  const input = await readImportRequest(request);
  const bytes = await input.file.arrayBuffer();
  // Old clients must never be able to write another year's snapshots.
  const parsed = input.yearAware
    ? await parseStockCustomerMaterialsReportWorkbookExcel(bytes)
    : await parseStockCustomerMaterialsWorkbookExcel(bytes).then((legacy) => ({
        report_year_be: CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE,
        issues: legacy.issues,
        sheets: legacy.sheets.map((sheet) => ({
          ...sheet,
          report_year_be: CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE,
          rows: sheet.rows.map((row) => ({
            ...row,
            report_year_be: CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE,
          })),
        })),
      }));
  const reportYearBe = parsed.report_year_be;
  if (input.expectedYear !== null && input.expectedYear !== reportYearBe) {
    return importError(
      "PERIOD_MISMATCH",
      "ปีในไฟล์ Excel ไม่ตรงกับปีที่ยืนยัน",
      409,
    );
  }
  const { importScope, yearAware } = input;
  const yearFields = yearAware ? { report_year_be: reportYearBe } : {};
  const sheets = validateWorkbookSheets(reportYearBe, parsed.sheets);
  const totalRows = sheets.reduce(
    (total, { sheet }) => total + sheet.rows.length,
    0,
  );
  const sourceUnits = sheets.flatMap(({ sheet }) =>
    sheet.rows.map((row) => row.item.unit),
  );
  const fileHash = sha256(new Uint8Array(bytes));
  const parsedHash = sha256(JSON.stringify({ sheets, issues: parsed.issues }));

  // A single token covers the exact file, actor, scope and every included
  // period. A change in any included period requires a new preview.
  const createPreviewToken = (
    states: readonly WorkbookSheetState[],
    unitPlan: CustomerMaterialsUnitPlan,
  ) =>
    sha256(
      JSON.stringify([
        previewVersion,
        importScope,
        user.id,
        reportYearBe,
        input.file.name,
        fileHash,
        parsedHash,
        unitPlan.fingerprint,
        states.map(({ period, state }) => [
          period.sheet_name,
          groupCode(period),
          periodDate(period),
          state.fingerprint,
        ]),
      ]),
    );

  if (input.action === "import_preview") {
    const { states, unitPlan } = await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const unitPlan = await readCustomerMaterialsUnitPlan(db, sourceUnits);
      const states = await readWorkbookReplaceState(db, sheets, false);
      return { states, unitPlan };
    });
    const issues = [
      ...workbookPreviewIssues(parsed.issues, states),
      ...unitPlanIssues(unitPlan, user),
    ];
    const warningCount = issues.filter(
      (issue) => issue.severity === "warning",
    ).length;
    const errorCount = issues.filter(
      (issue) => issue.severity === "error",
    ).length;
    const canConfirm = errorCount === 0;
    return NextResponse.json(
      {
        ok: true,
        action: "preview",
        preview: {
          import_scope: importScope,
          ...yearFields,
          source: {
            ...yearFields,
            file_name: input.file.name,
            sheet_names: sheets.map(({ sheet }) => sheet.name),
          },
          summary: {
            sheet_count: sheets.length,
            total_rows: totalRows,
            valid_rows: totalRows,
            invalid_rows: 0,
            warning_count: warningCount,
            error_count: errorCount,
          },
          existing_rows: states.reduce(
            (total, { state }) => total + state.rowCount,
            0,
          ),
          sheets: states.map(({ sheet, state }) => ({
            sheet_name: sheet.name,
            ...yearFields,
            report_caption: sheet.report_caption,
            period_caption: sheet.period_caption,
            existing_rows: state.rowCount,
            rows: sheet.rows.map((row) => responseRow(row, yearAware)),
          })),
          issues,
          unit_plan: unitPlan.entries,
          can_confirm: canConfirm,
          preview_token: canConfirm
            ? createPreviewToken(states, unitPlan)
            : null,
        },
      },
      { headers },
    );
  }

  const result = await withStockWriteTransaction(async (db) => {
    await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    // Master lock first, then period locks, in every writing path.
    await lockCustomerMaterialsUnitMasters(db);
    const unitPlan = await readCustomerMaterialsUnitPlan(db, sourceUnits);
    const states = await readWorkbookReplaceState(db, sheets, true);
    const issues = workbookPreviewIssues(parsed.issues, states);
    if (issues.some((issue) => issue.severity === "error")) {
      return { kind: "blocked" } as const;
    }
    if (input.previewToken !== createPreviewToken(states, unitPlan)) {
      return { kind: "stale" } as const;
    }

    // Recheck the current actor's role, not merely the preview result.
    if (unitPlan.entries.some((entry) => entry.action === "create")) {
      requireFactoryRole(user, "factory_admin");
    }
    // No writes above this point. Master inserts and all periods share the
    // same transaction. Any subsequent failure rolls back everything.
    const { references, created } = await confirmCustomerMaterialsUnitPlan(
      db,
      sourceUnits,
      unitPlan.fingerprint,
      user,
    );
    const imported: {
      sheet_name: CustomerMaterialsReportSheetName;
      report_year_be?: number;
      imported: number;
    }[] = [];
    for (const { sheet, period, state } of states) {
      const linkedRows = sheet.rows.map((row) => {
        const reference = references.get(row.item.unit ?? "");
        if (!reference) return invalidImportState();
        return rowWithUnitReference(row, reference);
      });
      await cancelSnapshots(db, period, state);
      const insertedIds = await insertMaterials(
        db,
        period,
        input.file.name,
        linkedRows,
      );
      const saved = await readReplaceState(db, period, false);
      if (
        saved.blocked ||
        saved.rowCount !== sheet.rows.length ||
        !sameIds(insertedIds, saved.documentIds) ||
        !sameIds(linkedRows.map(rowKey), saved.rowKeys) ||
        saved.unitReferences.size !== linkedRows.length ||
        saved.soSheets.size !== linkedRows.length ||
        linkedRows.some(
          (row) =>
            saved.soSheets.get(rowKey(row)) !== row.item.so_sheet ||
            !sameUnitReference(
              row.item.unit_ref,
              saved.unitReferences.get(rowKey(row)),
            ),
        )
      ) {
        return invalidImportState();
      }
      imported.push({
        sheet_name: sheet.name,
        ...yearFields,
        imported: saved.rowCount,
      });
    }

    const count = imported.reduce((total, sheet) => total + sheet.imported, 0);
    if (count !== totalRows) return invalidImportState();
    return {
      kind: "saved",
      count,
      sheets: imported,
      createdUnits: created.map(({ id, code, name }) => ({ id, code, name })),
    } as const;
  });

  if (result.kind === "blocked") {
    return importError(
      "IMPORT_SCOPE_INVALID",
      "พบงวดที่ไม่สามารถแทนที่ได้ กรุณาตรวจสอบไฟล์และโหลดข้อมูลใหม่",
      409,
    );
  }
  if (result.kind === "stale") {
    return importError(
      "STALE_PREVIEW",
      "ไฟล์ งวด หรือข้อมูลวัสดุมีการเปลี่ยนแปลง กรุณาตรวจสอบ Excel ใหม่",
      409,
    );
  }

  return NextResponse.json(
    {
      ok: true,
      action: "confirm",
      import_scope: importScope,
      ...yearFields,
      imported: result.count,
      sheets: result.sheets,
      created_units: result.createdUnits,
    },
    { status: 201, headers },
  );
}

function unitErrorResponse(error: CustomerMaterialsUnitMasterError) {
  const status =
    error.code === "UNIT_MASTER_INVALID"
      ? 503
      : [
            "UNIT_PLAN_STALE",
            "UNIT_CODE_CONFLICT",
            "UNIT_INACTIVE",
            "UNIT_AMBIGUOUS",
          ].includes(error.code)
        ? 409
        : 400;
  return NextResponse.json(
    { ok: false, code: error.code, message: error.message },
    { status, headers },
  );
}

function importErrorResponse(error: unknown) {
  if (error instanceof CustomerMaterialsUnitMasterError) {
    return unitErrorResponse(error);
  }
  if (error instanceof FactoryAuthError) return authErrorResponse(error);
  if (error instanceof CustomerMaterialsExcelError) {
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
      { status: 400, headers },
    );
  }
  if (error instanceof BackendError) {
    const uncertain = error.code === "DB_TRANSACTION_FAILED";
    return importError(
      uncertain
        ? "STOCK_CUSTOMER_MATERIALS_WRITE_UNCERTAIN"
        : "STOCK_CUSTOMER_MATERIALS_IMPORT_UNAVAILABLE",
      uncertain
        ? "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดข้อมูลล่าสุดก่อนนำเข้าใหม่"
        : "ไม่สามารถตรวจสอบหรือบันทึก Excel ได้ในขณะนี้",
      503,
    );
  }
  console.error("STOCK_CUSTOMER_MATERIALS_IMPORT_FAILED");
  return importError(
    "STOCK_CUSTOMER_MATERIALS_IMPORT_FAILED",
    "เกิดข้อผิดพลาดในการนำเข้า Excel กรุณาโหลดข้อมูลใหม่และตรวจสอบก่อนนำเข้าซ้ำ",
    500,
  );
}

async function authorize(): Promise<AuthenticatedFactoryUser> {
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  requireFactoryModule(user, moduleKey);
  return user;
}

function errorResponse(error: unknown, writing: boolean) {
  if (error instanceof CustomerMaterialsUnitMasterError) {
    return unitErrorResponse(error);
  }
  if (error instanceof FactoryAuthError) return authErrorResponse(error);
  if (error instanceof MaterialDeleteConflict) {
    return NextResponse.json(
      {
        ok: false,
        code: "STOCK_CUSTOMER_MATERIALS_DELETE_CONFLICT",
        message:
          "ไม่สามารถลบวัสดุถาวรได้ กรุณาตรวจสอบข้อมูลอ้างอิงและโหลดข้อมูลใหม่",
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
          ? "STOCK_CUSTOMER_MATERIALS_WRITE_UNCERTAIN"
          : "STOCK_CUSTOMER_MATERIALS_UNAVAILABLE",
        message: uncertain
          ? "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดข้อมูลใหม่และตรวจสอบก่อนบันทึกซ้ำ"
          : "ไม่สามารถเชื่อมต่อข้อมูลวัสดุคงเหลือลูกค้าได้ในขณะนี้",
      },
      { status: 503, headers },
    );
  }
  const code = writing
    ? "STOCK_CUSTOMER_MATERIALS_SAVE_FAILED"
    : "STOCK_CUSTOMER_MATERIALS_READ_FAILED";
  console.error(code);
  return NextResponse.json(
    {
      ok: false,
      code,
      message: writing
        ? "เกิดข้อผิดพลาดในการบันทึกวัสดุคงเหลือลูกค้า"
        : "เกิดข้อผิดพลาดในการอ่านวัสดุคงเหลือลูกค้า",
    },
    { status: 500, headers },
  );
}

async function listReportYears(db: StockWriteQueries): Promise<number[]> {
  const prefix = `${moduleKey}:`;
  const records = await db.query(
    `SELECT DISTINCT d.source_group_code,
       to_char(d.document_date, 'YYYY-MM-DD') AS document_date
     FROM foliar_fertilizer.m_stock_documents d
     WHERE d.document_type = 'SNAPSHOT' AND d.status = 'CONFIRMED'
       AND left(d.source_group_code, length($1::text)) = $1::text`,
    [prefix],
  );
  const years = new Set<number>();
  for (const record of records) {
    const code = text(record.source_group_code, invalidStored);
    const suffix = code.slice(prefix.length);
    const qualified = /^(\d{4}):(.+)$/.exec(suffix);
    const year = qualified
      ? Number(qualified[1])
      : CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE;
    const period = requirePeriod(
      year,
      qualified ? qualified[2] : suffix,
      invalidStored,
    );
    // Reject malformed or misdated scopes rather than silently listing them.
    if (
      groupCode(period) !== code ||
      periodDate(period) !== record.document_date
    ) {
      return invalidStored();
    }
    years.add(year);
  }
  return [...years].sort((a, b) => b - a);
}

export async function GET(request: NextRequest) {
  try {
    await authorize();
    const params = request.nextUrl.searchParams;
    if (params.size === 1 && params.get("action") === "list_years") {
      const years = await withStockWriteTransaction(async (db) => {
        await db.query(
          "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
        );
        return listReportYears(db);
      });
      return NextResponse.json({ ok: true, years }, { headers });
    }
    const yearAware = params.has("report_year_be");
    if (
      params.size !== (yearAware ? 2 : 1) ||
      params.getAll("sheet_name").length !== 1 ||
      (yearAware && params.getAll("report_year_be").length !== 1)
    ) {
      return invalid();
    }
    const rawYear = params.get("report_year_be");
    let year: number | undefined;
    if (yearAware) {
      if (rawYear === null || !/^\d{4}$/.test(rawYear)) return invalid();
      year = Number(rawYear);
    }
    const period = readPeriodRef(params.get("sheet_name"), year, yearAware);
    const result = await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      return periodResponse(
        period,
        await readPeriod(db, period, false),
        yearAware,
      );
    });
    return NextResponse.json({ ok: true, ...result }, { headers });
  } catch (error) {
    return errorResponse(error, false);
  }
}

export async function POST(request: NextRequest) {
  const importing =
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ===
    "multipart/form-data";

  try {
    assertTrustedAuthRequest(
      request,
      importing ? maxImportRequestBytes : maxBodyBytes,
    );
    assertCsrf(request);
    const user = await authorize();

    if (importing) {
      return await importMaterials(request, user);
    }

    const { period, yearAware, expectedRevision, changes, deletedRefs } =
      parseSave(await readBody(request));

    const result = await withStockWriteTransaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
      // Use the same lock ordering as imports; a deletion-only batch need
      // not access the master table.
      if (changes.length > 0) await lockCustomerMaterialsUnitMasters(db);
      // Serialize even the first write to a previously empty sheet.
      await lockPeriod(db, period);
      const records = await readPeriod(db, period, true);
      const current = periodResponse(period, records, yearAware);
      if (current.revision !== expectedRevision)
        return { kind: "stale" } as const;

      const byKey = new Map(records.map((entry) => [rowKey(entry.row), entry]));
      const inserts: ReportRow[] = [];
      const updates: { entry: StoredRow; row: ReportRow }[] = [];
      const deletions: StoredRow[] = [];
      for (const ref of deletedRefs) {
        const existing = byKey.get(ref);
        if (!existing) return invalid();
        deletions.push(existing);
      }

      const linkedChanges = await resolveManualUnitReferences(
        db,
        changes,
        byKey,
      );
      for (const row of linkedChanges) {
        const existing = byKey.get(rowKey(row));
        if (!existing) {
          assertValidChange(period, row);
          inserts.push(row);
        } else if (JSON.stringify(existing.row) !== JSON.stringify(row)) {
          assertValidChange(period, row, existing.row);
          updates.push({ entry: existing, row });
        }
      }

      for (const { entry, row } of updates)
        await updateMaterial(db, period, entry, row);
      for (const row of inserts) await insertMaterial(db, period, row);
      for (const entry of deletions) await deleteMaterial(db, period, entry);
      const saved =
        inserts.length || updates.length || deletions.length
          ? periodResponse(
              period,
              await readPeriod(db, period, false),
              yearAware,
            )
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
          code: "STOCK_CUSTOMER_MATERIALS_CHANGED",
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
    if (importing) return importErrorResponse(error);
    return errorResponse(error, true);
  }
}
