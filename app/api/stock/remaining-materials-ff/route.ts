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
  STOCK_MATERIAL_FF_DAILY_FIELDS,
  STOCK_MATERIAL_FF_MONTHS_2569,
  STOCK_MATERIAL_FF_LEGACY_REPORT_YEAR_BE,
  STOCK_MATERIAL_FF_SUMMARY_FIELDS,
  blankStockMaterialDaily,
  blankStockMaterialSheet,
  blankStockMaterialSummary,
  resolveStockMaterialReportPeriod,
  stockMaterialReportDateForDay,
  stockMaterialReportLegacyPeriod,
  stockMaterialReportPeriodKey,
  isValidStockMaterialNumber,
  stockMaterialRowRef,
  stockMaterialSourceSheetName,
  validateStockMaterialSheet,
  type StockMaterialDailyEntry,
  type StockMaterialPeriod,
  type StockMaterialReportPeriodRef,
  type StockMaterialReportSheet,
  type StockMaterialResolvedReportPeriod,
  type StockMaterialRow,
  type StockMaterialRowRef,
  type StockMaterialSheet,
} from "@/src/features/stock_remaining_materials_ff/stock_remaining_materials_ff_domain";
import {
  withStockWriteTransaction,
  type StockWriteQueries,
} from "../_lib/stock-write-database.ts";
import {
  StockRemainingMaterialsFfExcelError,
  parseStockRemainingMaterialsFfReportWorkbookExcel,
  type StockRemainingMaterialsFfExcelSheet,
} from "../_lib/stock-remaining-materials-ff-import-parser";
import {
  StockUnitMasterError,
  confirmStockUnitPlan,
  lockStockUnitMasters,
  readStockUnitPlan,
  resolveExistingStockUnitReferences,
  type StockUnitPlan,
  type StockUnitReference,
} from "../_lib/stock-unit-master";

// Keep this report isolated from FG, RM, WIP and other packaging reports.
const moduleKey = "stock_remaining_materials_ff";
const headers = { "Cache-Control": "no-store" };
const maxBodyBytes = 4 * 1024 * 1024;
const maxChangedRows = 2000;
const importScope = "replace_report_year_workbook_sheets";
const previewVersion = "remaining-materials-ff-workbook-v1";
const importBatchSize = 100;
const maxImportRows = 10000;

type Period = StockMaterialPeriod | StockMaterialReportPeriodRef;
type MaterialSheet = StockMaterialSheet | StockMaterialReportSheet;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// GET action=list_years returns { ok, years }.
// GET returns { ok, sheet, revision }. Legacy year_be/month callers are kept.
// Year-aware callers use report_year_be + sheet_name; multipart POST handles
// import_preview/import_confirm with the same trusted-origin and CSRF guards.
// POST accepts { action: "save_sheet", period, expected_revision, changes,
//                 delete_refs?, confirm_hard_delete? }.
// Changes contain complete StockMaterialRow values for added/edited rows only.
// Only explicit, confirmed delete_refs remove saved rows permanently.
// Omitting a row never deletes it. No totals or prices are recalculated.
// New manual rows must reuse active unit masters; references are server-owned
// metadata. Existing rows keep their historical unit and API response shape.

function invalid(): never {
  throw new FactoryAuthError("INVALID_REQUEST", 400);
}

function invalidStored(): never {
  throw new Error("STOCK_MATERIAL_FF_SNAPSHOT_INVALID");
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
  if (typeof value !== "string" || value.includes("\0") || /[\uD800-\uDFFF]/u.test(value)) return reject();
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

function parsePeriod(year: unknown, month: unknown): StockMaterialPeriod {
  if (year === 2568 && month === 12) {
    return { view: "MONTH", year_be: 2568, month: 12 };
  }
  if (year === 2569) {
    const allowed = STOCK_MATERIAL_FF_MONTHS_2569.find(
      (value) => value === month,
    );
    if (allowed !== undefined)
      return { view: "MONTH", year_be: 2569, month: allowed };
  }
  return invalid();
}

function readReportPeriod(year: unknown, sheet: unknown): StockMaterialReportPeriodRef {
  const resolved = resolveStockMaterialReportPeriod(year, sheet);
  if (!resolved) return invalid();
  return { report_year_be: resolved.report_year_be, sheet_name: resolved.sheet_name };
}

function resolvedPeriod(period: Period): StockMaterialResolvedReportPeriod {
  const reference = "view" in period
    ? { report_year_be: STOCK_MATERIAL_FF_LEGACY_REPORT_YEAR_BE, sheet_name: stockMaterialSourceSheetName(period) }
    : period;
  const resolved = resolveStockMaterialReportPeriod(
    reference.report_year_be, reference.sheet_name,
  );
  if (!resolved) return invalidStored();
  return resolved;
}

// The original eleven periods retain their existing group and date. New
// periods have a separate year/sheet-qualified group (including carryovers).
function groupCode(period: Period): string {
  const resolved = resolvedPeriod(period);
  return stockMaterialReportLegacyPeriod(resolved)
    ? moduleKey
    : `${moduleKey}:${stockMaterialReportPeriodKey(resolved)}`;
}

function sourceSheetName(period: Period): string {
  return resolvedPeriod(period).sheet_name;
}

function blankPeriodSheet(period: Period): MaterialSheet {
  if ("view" in period) return blankStockMaterialSheet(period);
  return {
    id: stockMaterialReportPeriodKey(period),
    period: { ...period },
    source_sheet_name: period.sheet_name,
    rows: [], created_at: "", updated_at: "",
  };
}

function dateInPeriod(date: string, period: Period): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    stockMaterialReportDateForDay(resolvedPeriod(period), Number(date.slice(-2))) === date;
}

function readQueryPeriod(params: URLSearchParams): Period {
  if (params.has("report_year_be") || params.has("sheet_name")) {
    const year = params.get("report_year_be");
    const sheet = params.get("sheet_name");
    if (params.size !== 2 || year === null || !/^\d{4}$/.test(year) || sheet === null) {
      return invalid();
    }
    return readReportPeriod(Number(year), sheet);
  }
  const year = params.get("year_be");
  const month = params.get("month");
  if (
    params.size !== 2 ||
    year === null ||
    month === null ||
    !/^\d{4}$/.test(year) ||
    !/^\d{1,2}$/.test(month)
  )
    return invalid();
  return parsePeriod(Number(year), Number(month));
}

function readBodyPeriod(value: unknown): Period {
  const source = record(value);
  if (Object.hasOwn(source, "report_year_be") || Object.hasOwn(source, "sheet_name")) {
    onlyFields(source, ["report_year_be", "sheet_name"]);
    return readReportPeriod(source.report_year_be, source.sheet_name);
  }
  onlyFields(source, ["view", "year_be", "month"]);
  if (source.view !== "MONTH") return invalid();
  return parsePeriod(source.year_be, source.month);
}

function periodDate(period: Period): string {
  const date = stockMaterialReportDateForDay(resolvedPeriod(period), 1);
  if (date === null) return invalidStored();
  return date;
}

async function lockPeriod(db: StockWriteQueries, period: Period): Promise<void> {
  const resolved = resolvedPeriod(period);
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtext($1::text), $2::integer)",
    [groupCode(period), resolved.source_year_be * 100 + resolved.month],
  );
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
  if (!isValidStockMaterialNumber(raw)) return reject();
  return raw;
}

function readRow(
  value: unknown,
  period: Period,
  reject: Reject = invalid,
): StockMaterialRow {
  const row = record(value, reject);
  onlyFields(
    row,
    ["item", "summary", "remark", "safety_stock", "daily"],
    reject,
  );
  const item = record(row.item, reject);
  onlyFields(
    item,
    ["source_row", "client_id", "no", "category", "code", "name", "unit"],
    reject,
  );
  const { source_row, client_id, no } = item;

  if (
    typeof source_row !== "number" ||
    !Number.isSafeInteger(source_row) ||
    (no !== null &&
      (typeof no !== "number" || !Number.isSafeInteger(no) || no < 1))
  )
    return reject();

  if (client_id === undefined) {
    if (source_row < 6) return reject();
  } else if (
    typeof client_id !== "string" ||
    !uuidPattern.test(client_id) ||
    source_row !== 0 ||
    no !== null
  )
    return reject();

  const name = text(item.name, reject);
  if (!name.trim()) return reject();

  const source = record(row.summary, reject);
  onlyFields(source, STOCK_MATERIAL_FF_SUMMARY_FIELDS, reject);
  const summary = blankStockMaterialSummary();
  for (const field of STOCK_MATERIAL_FF_SUMMARY_FIELDS) {
    summary[field] = numericText(source[field], reject);
  }

  if (!Array.isArray(row.daily) || row.daily.length > 31) return reject();
  const daily: StockMaterialDailyEntry[] = [];
  const dates = new Set<string>();
  for (const raw of row.daily as unknown[]) {
    const entry = record(raw, reject);
    onlyFields(entry, ["date", "values"], reject);
    const date = text(entry.date, reject);
    if (!dateInPeriod(date, period) || dates.has(date))
      return reject();
    dates.add(date);
    const rawValues = record(entry.values, reject);
    onlyFields(rawValues, STOCK_MATERIAL_FF_DAILY_FIELDS, reject);
    const values = blankStockMaterialDaily();
    for (const field of STOCK_MATERIAL_FF_DAILY_FIELDS) {
      values[field] = numericText(rawValues[field], reject);
    }
    daily.push({ date, values });
  }
  daily.sort((left, right) => left.date.localeCompare(right.date));

  return {
    item: {
      source_row,
      ...(client_id === undefined ? {} : { client_id }),
      no,
      category: nullableText(item.category, reject),
      code: nullableText(item.code, reject),
      name,
      unit: nullableText(item.unit, reject),
    },
    summary,
    remark: text(row.remark, reject),
    safety_stock: text(row.safety_stock, reject),
    daily,
  };
}

function assertValidSheet(sheet: MaterialSheet, reject: Reject): void {
  const period = sheet.period;
  if ("view" in period) {
    if (Object.keys(validateStockMaterialSheet({ ...sheet, period })).length > 0) reject();
    return;
  }
  if (sheet.id !== stockMaterialReportPeriodKey(period) ||
      sheet.source_sheet_name !== period.sheet_name) reject();
  const refs = new Set<StockMaterialRowRef>();
  for (const raw of sheet.rows) {
    const row = readRow(raw, period, reject);
    const ref = stockMaterialRowRef(row);
    if (refs.has(ref)) reject();
    refs.add(ref);
  }
}

function readDeleteRefs(value: unknown): StockMaterialRowRef[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxChangedRows) return invalid();

  const refs: StockMaterialRowRef[] = [];
  const seen = new Set<StockMaterialRowRef>();

  for (const ref of value as unknown[]) {
    if (
      !(
        (typeof ref === "number" && Number.isSafeInteger(ref) && ref >= 6) ||
        (typeof ref === "string" && uuidPattern.test(ref))
      )
    )
      return invalid();
    if (seen.has(ref)) return invalid();
    seen.add(ref);
    refs.push(ref);
  }

  return refs;
}

function parseSave(value: unknown) {
  const body = record(value);
  onlyFields(body, [
    "action",
    "period",
    "expected_revision",
    "changes",
    "delete_refs",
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
  const sheet = { ...blankPeriodSheet(period), rows: changes };
  assertValidSheet(sheet, invalid);

  const deleteRefs = readDeleteRefs(body.delete_refs);
  if (
    changes.length + deleteRefs.length > maxChangedRows ||
    (body.confirm_hard_delete !== undefined &&
      body.confirm_hard_delete !== true) ||
    (deleteRefs.length > 0 && body.confirm_hard_delete !== true)
  )
    return invalid();

  const deleting = new Set(deleteRefs);
  if (changes.some((row) => deleting.has(stockMaterialRowRef(row))))
    return invalid();

  return { period, expectedRevision, changes, deleteRefs };
}

type StoredRow = {
  itemId: string;
  documentId: string;
  lineId: string;
  row: StockMaterialRow;
  sourceData: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

function readStoredRow(
  raw: Record<string, unknown>,
  period: Period,
): StoredRow {
  const sourceData = record(raw.source_data, invalidStored);
  if (raw.source_sheet_name !== sourceSheetName(period))
    return invalidStored();
  const row = readRow(
    {
      item: {
        source_row: sourceData.source_row,
        ...(sourceData.client_id === undefined
          ? {}
          : { client_id: sourceData.client_id }),
        no: sourceData.no,
        category: raw.category,
        code: raw.code,
        name: raw.name,
        unit: raw.unit,
      },
      summary: sourceData.summary,
      remark: raw.remark,
      safety_stock: sourceData.safety_stock,
      daily: sourceData.daily,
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

async function readMonth(
  db: StockWriteQueries,
  period: Period,
  lock: boolean,
): Promise<StoredRow[]> {
  const rows = await db.query(
    `SELECT
       i.id::text AS item_id,
       d.id::text AS document_id,
       l.id::text AS line_id,
       i.item_group AS category,
       i.item_code AS code,
       i.name,
       NULLIF(i.stock_unit, '') AS unit,
       COALESCE(l.note, '') AS remark,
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
       AND i.item_type = 'PACKAGING'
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
    // Each material snapshot belongs to one document in this report/month.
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
  return records;
}

function monthResponse(period: Period, records: StoredRow[]) {
  const sheet: MaterialSheet = {
    ...blankPeriodSheet(period),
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

  // Stable order, exact text and database IDs detect a stale monthly draft.
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        groupCode(period),
        stockMaterialReportLegacyPeriod(resolvedPeriod(period)) ?? {
          report_year_be: resolvedPeriod(period).report_year_be,
          sheet_name: sourceSheetName(period),
        },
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

function sourceDataFor(row: StockMaterialRow) {
  return {
    source_row: row.item.source_row,
    ...(row.item.client_id === undefined
      ? {}
      : { client_id: row.item.client_id }),
    no: row.item.no,
    summary: row.summary,
    safety_stock: row.safety_stock,
    daily: row.daily,
  };
}

async function insertMaterial(
  db: StockWriteQueries,
  period: Period,
  row: StockMaterialRow,
  unitRef: StockUnitReference,
) {
  const itemId = returnedId(
    await db.query(
      `INSERT INTO foliar_fertilizer.m_stock_items (
       item_type, item_code, item_group, name, stock_unit
     ) VALUES ('PACKAGING', $1, $2, $3, $4)
     RETURNING id::text AS id`,
      [row.item.code, row.item.category, row.item.name, row.item.unit ?? ""],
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
        sourceSheetName(period),
        JSON.stringify({ ...sourceDataFor(row), unit_ref: unitRef }),
        row.remark,
      ],
    ),
  );
}

async function updateMaterial(
  db: StockWriteQueries,
  entry: StoredRow,
  row: StockMaterialRow,
) {
  // Master fields are not editable in the existing monthly workspace.
  // Preserve source metadata and write only the monthly snapshot fields.
  returnedId(
    await db.query(
      `UPDATE foliar_fertilizer.r_stock_document_lines
     SET source_data = $2::json, note = $3, updated_at = clock_timestamp()
     WHERE id = $1::bigint
     RETURNING id::text AS id`,
      [
        entry.lineId,
        JSON.stringify({ ...entry.sourceData, ...sourceDataFor(row) }),
        row.remark,
      ],
    ),
  );
}

/* ---------------- Hard delete: explicit monthly material rows ---------------- */

function materialDeleteTargets(entries: readonly StoredRow[]): string {
  // StockWriteQueries accepts scalar SQL parameters. Encode verified server IDs
  // as JSON, rather than interpolating a list into SQL or accepting client IDs.
  return JSON.stringify(
    entries.map((entry) => ({
      item_id: entry.itemId,
      document_id: entry.documentId,
      line_id: entry.lineId,
    })),
  );
}

async function hasMaterialDeleteReferences(
  db: StockWriteQueries,
  targets: string,
): Promise<boolean> {
  const rows = await db.query(
    `WITH targets AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb)
       AS t(item_id bigint, document_id bigint, line_id bigint)
     )
     SELECT EXISTS (
       SELECT 1
       FROM targets t
       JOIN foliar_fertilizer.r_stock_document_lines l
         ON (l.item_id = t.item_id OR l.document_id = t.document_id)
        AND l.id <> t.line_id
       UNION ALL
       SELECT 1
       FROM targets t
       JOIN foliar_fertilizer.m_stock_documents d
         ON d.reference_document_id = t.document_id
       UNION ALL
       SELECT 1
       FROM targets t
       JOIN foliar_fertilizer.r_stock_document_lines l
         ON l.source_line_id = t.line_id
     ) AS blocked`,
    [targets],
  );
  const blocked = rows[0]?.blocked;
  if (rows.length !== 1 || typeof blocked !== "boolean") return invalidStored();
  return blocked;
}

function assertMaterialDeletedIds(
  rows: Record<string, unknown>[],
  expected: readonly string[],
): void {
  const actual = new Set(rows.map((row) => databaseId(row.id)));
  if (
    rows.length !== expected.length ||
    actual.size !== expected.length ||
    expected.some((id) => !actual.has(id))
  )
    return invalidStored();
}

async function deleteMaterials(
  db: StockWriteQueries,
  period: Period,
  entries: readonly StoredRow[],
  targets: string,
): Promise<void> {
  // readMonth(..., true) already locks these rows, documents and item masters.
  // Each target is exactly one verified PACKAGING snapshot in this report/month.
  // Any unexpected foreign key, SQL error or affected-ID mismatch must throw so
  // the transaction rolls back every deletion, insertion and update in the save.
  const deletedLines = await db.query(
    `DELETE FROM foliar_fertilizer.r_stock_document_lines l
     USING jsonb_to_recordset($1::jsonb)
       AS t(item_id bigint, document_id bigint, line_id bigint)
     WHERE l.id = t.line_id
       AND l.document_id = t.document_id
       AND l.item_id = t.item_id
       AND l.owner_kind = 'COMPANY'
     RETURNING l.id::text AS id`,
    [targets],
  );
  assertMaterialDeletedIds(
    deletedLines,
    entries.map((entry) => entry.lineId),
  );

  const deletedDocuments = await db.query(
    `DELETE FROM foliar_fertilizer.m_stock_documents d
     USING jsonb_to_recordset($1::jsonb)
       AS t(item_id bigint, document_id bigint, line_id bigint)
     WHERE d.id = t.document_id
       AND d.document_type = 'SNAPSHOT'
       AND d.source_group_code = $2
       AND d.document_date = $3::date
       AND d.status = 'CONFIRMED'
     RETURNING d.id::text AS id`,
    [targets, groupCode(period), periodDate(period)],
  );
  assertMaterialDeletedIds(
    deletedDocuments,
    entries.map((entry) => entry.documentId),
  );

  const deletedItems = await db.query(
    `DELETE FROM foliar_fertilizer.m_stock_items i
     USING jsonb_to_recordset($1::jsonb)
       AS t(item_id bigint, document_id bigint, line_id bigint)
     WHERE i.id = t.item_id
       AND i.item_type = 'PACKAGING'
       AND i.is_active = true
     RETURNING i.id::text AS id`,
    [targets],
  );
  assertMaterialDeletedIds(
    deletedItems,
    entries.map((entry) => entry.itemId),
  );
}

async function authorize() {
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  requireFactoryModule(user, moduleKey);
  return user;
}

function errorResponse(error: unknown, writing: boolean) {
  if (error instanceof FactoryAuthError) return authErrorResponse(error);
  if (error instanceof StockRemainingMaterialsFfExcelError) {
    const status = error.code === "FILE_TOO_LARGE" ? 413
      : error.code === "IMPORT_SCOPE_INVALID" || error.code === "PREVIEW_STALE" ? 409 : 400;
    return NextResponse.json({
      ok: false, code: error.code, message: error.message,
      issues: [{ severity: "error", code: error.code, message: error.message,
        ...(error.cell ? { cell: error.cell } : {}),
        ...(error.sheet_name ? { sheet_name: error.sheet_name } : {}),
      }],
    }, { status, headers });
  }
  if (error instanceof StockUnitMasterError) {
    const status = error.code === "UNIT_MASTER_INVALID" ? 503
      : error.code === "UNIT_INVALID" ? 400 : 409;
    return NextResponse.json({ ok: false, code: error.code, message: error.message }, { status, headers });
  }
  if (error instanceof BackendError) {
    const uncertain = writing && error.code === "DB_TRANSACTION_FAILED";
    return NextResponse.json(
      {
        ok: false,
        code: uncertain
          ? "STOCK_MATERIAL_FF_WRITE_UNCERTAIN"
          : "STOCK_MATERIAL_FF_UNAVAILABLE",
        message: uncertain
          ? "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดข้อมูลใหม่และตรวจสอบก่อนบันทึกซ้ำ"
          : writing
            ? "ไม่สามารถบันทึกวัสดุคงเหลือได้ในขณะนี้"
            : "ไม่สามารถอ่านข้อมูลวัสดุคงเหลือได้ในขณะนี้",
      },
      { status: 503, headers },
    );
  }
  const code = writing
    ? "STOCK_MATERIAL_FF_SAVE_FAILED"
    : "STOCK_MATERIAL_FF_READ_FAILED";
  console.error(code);
  return NextResponse.json(
    {
      ok: false,
      code,
      message: writing
        ? "เกิดข้อผิดพลาดในการบันทึกวัสดุคงเหลือ"
        : "เกิดข้อผิดพลาดในการอ่านวัสดุคงเหลือ",
    },
    { status: 500, headers },
  );
}

/* ---------------- Excel workbook preview / confirm ---------------- */

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function excelError(code: string, message: string, sheet?: string): never {
  throw new StockRemainingMaterialsFfExcelError(code, message, undefined, sheet);
}

// Limit the actual streamed multipart body, not just Content-Length.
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
    return excelError("IMPORT_SCOPE_REQUIRED", "กรุณายืนยันการแทนที่เฉพาะงวดที่มีข้อมูลใน Excel");
  }
  const allowed = ["action", "import_scope", "file"];
  if (action === "import_confirm") allowed.push("preview_token", "report_year_be");
  for (const key of form.keys()) {
    if (!allowed.includes(key) || form.getAll(key).length !== 1) return invalid();
  }
  const file = form.get("file");
  if (file === null || typeof file === "string" || !file.name.toLowerCase().endsWith(".xlsx") ||
      file.name.includes("\0") || /[\uD800-\uDFFF]/u.test(file.name) || file.name.length > 255 || file.size === 0 || file.size >= maxBodyBytes) return invalid();
  const token = form.get("preview_token");
  const year = form.get("report_year_be");
  if (action === "import_confirm" &&
      (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) ||
       typeof year !== "string" || !/^\d{4}$/.test(year))) return invalid();
  return { action, file, token, expectedYear: typeof year === "string" ? Number(year) : null };
}

type ImportIssue = {
  severity: "error" | "warning";
  code: string;
  message: string;
  sheet_name?: string;
  cell?: string;
  source_row?: number;
};

type ReplacementState = {
  sheet: StockRemainingMaterialsFfExcelSheet;
  records: StoredRow[];
  fingerprint: string;
  blocked: boolean;
};

// Validate all source rows before any write. A physical row is the identity;
// duplicate product codes are allowed, duplicate physical rows are not.
function validateImportSheets(reportYearBe: number, sheets: readonly StockRemainingMaterialsFfExcelSheet[]): void {
  if (sheets.length === 0 || sheets.length > 13) return invalid();
  const keys = new Set<string>();
  let total = 0;
  for (const sheet of sheets) {
    const period = resolveStockMaterialReportPeriod(reportYearBe, sheet.period.sheet_name);
    if (!period || sheet.period.report_year_be !== reportYearBe ||
        sheet.id !== stockMaterialReportPeriodKey(period) ||
        sheet.source_sheet_name !== period.sheet_name || keys.has(sheet.id) ||
        sheet.rows.length === 0) {
      return excelError("INVALID_PERIOD", "ปีรายงานหรือชื่อชีตไม่ถูกต้อง", sheet.source_sheet_name);
    }
    keys.add(sheet.id);
    total += sheet.rows.length;
    if (total > maxImportRows) return excelError("TOO_MANY_ROWS", "นำเข้าได้ไม่เกิน 10,000 รายการต่อครั้ง");
    const seen = new Set<number>();
    for (const row of sheet.rows) {
      const reject = () => excelError("INVALID_SOURCE_ROW", `ข้อมูลแถว ${row.item.source_row} ไม่ถูกต้อง`, sheet.source_sheet_name);
      const checked = readRow(row, sheet.period, reject);
      if (checked.item.client_id !== undefined || seen.has(checked.item.source_row) ||
          !checked.item.unit?.trim()) reject();
      seen.add(checked.item.source_row);
    }
  }
}

// Query the complete document scope as well as the visible rows. An empty,
// shared, or malformed document must not be silently hidden by the UI joins.
async function readReplacementState(
  db: StockWriteQueries,
  sheet: StockRemainingMaterialsFfExcelSheet,
  lock: boolean,
): Promise<ReplacementState> {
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
  const records = await readMonth(db, period, lock);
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
    documents.some((row) => !documentIds.has(databaseId(row.id)) ||
      row.customer_id !== null || row.reference_document_id !== null) ||
    lines.some((row) => lineById.get(databaseId(row.id))?.documentId !== databaseId(row.document_id) ||
      row.line_no !== 1 || row.owner_customer_id !== null || row.source_line_id !== null);
  if (!blocked && records.length > 0) {
    blocked = await hasMaterialDeleteReferences(db, materialDeleteTargets(records));
  }
  const fingerprint = sha256(JSON.stringify([
    monthResponse(period, records).revision,
    documents, lines, records.map(({ sourceData }) => sourceData), blocked,
  ]));
  return { sheet, records, fingerprint, blocked };
}

async function readWorkbookState(
  db: StockWriteQueries,
  sheets: readonly StockRemainingMaterialsFfExcelSheet[],
  lock: boolean,
): Promise<ReplacementState[]> {
  // Acquire all period locks in a stable order, after the global unit lock.
  if (lock) {
    const ordered = [...sheets].sort((left, right) =>
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
    );
    for (const sheet of ordered) await lockPeriod(db, sheet.period);
  }
  const states: ReplacementState[] = [];
  for (const sheet of sheets) states.push(await readReplacementState(db, sheet, lock));
  return states;
}

async function cancelImportSnapshots(db: StockWriteQueries, state: ReplacementState): Promise<void> {
  if (state.blocked) return excelError("IMPORT_SCOPE_INVALID", "พบข้อมูลเดิมที่ไม่สามารถแทนที่ได้", state.sheet.source_sheet_name);
  if (state.records.length === 0) return;
  const period = state.sheet.period;
  // Preserve old items, lines and documents. Only confirmed headers in the
  // exact locked scope are cancelled; the manual hard-delete API is unchanged.
  const updated = await db.query(
    `UPDATE foliar_fertilizer.m_stock_documents d
     SET status = 'CANCELLED', updated_at = clock_timestamp()
     WHERE d.id = ANY(string_to_array($1, ',')::bigint[])
       AND d.document_type = 'SNAPSHOT' AND d.source_group_code = $2
       AND d.document_date = $3::date AND d.status = 'CONFIRMED'
     RETURNING d.id::text AS id`,
    [state.records.map((entry) => entry.documentId).join(","), groupCode(period), periodDate(period)],
  );
  assertMaterialDeletedIds(updated, state.records.map((entry) => entry.documentId));
}

function materialIdentity(item: { code: unknown; category: unknown; name: unknown; unit: unknown }): string {
  return JSON.stringify([item.code, item.category, item.name, item.unit]);
}

// Batch writes to reduce database round trips. Pair only newly inserted
// masters by their complete literal attributes; identical masters are
// interchangeable, but each imported row receives its own new ID.
async function insertImportRows(
  db: StockWriteQueries,
  sheet: StockRemainingMaterialsFfExcelSheet,
  fileName: string,
  references: ReadonlyMap<string, StockUnitReference>,
): Promise<void> {
  for (let offset = 0; offset < sheet.rows.length; offset += importBatchSize) {
    const batch = sheet.rows.slice(offset, offset + importBatchSize);
    const items = await db.query(
      `INSERT INTO foliar_fertilizer.m_stock_items (item_type, item_code, item_group, name, stock_unit)
       SELECT 'PACKAGING', i.code, i.category, i.name, i.unit
       FROM json_to_recordset($1::json) AS i(code text, category text, name text, unit text)
       RETURNING id::text AS id, item_code AS code, item_group AS category, name, stock_unit AS unit`,
      [JSON.stringify(batch.map(({ item }) => ({ code: item.code, category: item.category, name: item.name, unit: item.unit })))],
    );
    if (items.length !== batch.length || new Set(items.map((row) => databaseId(row.id))).size !== batch.length) return invalidStored();
    const byIdentity = new Map<string, string[]>();
    for (const item of items) {
      const key = materialIdentity({ code: item.code, category: item.category, name: item.name, unit: item.unit });
      const ids = byIdentity.get(key) ?? [];
      ids.push(databaseId(item.id));
      byIdentity.set(key, ids);
    }
    const documents = await db.query(
      `INSERT INTO foliar_fertilizer.m_stock_documents (document_type, document_date, source_group_code, status)
       SELECT 'SNAPSHOT', $1::date, $2, 'CONFIRMED' FROM generate_series(1, $3::integer)
       RETURNING id::text AS id`,
      [periodDate(sheet.period), groupCode(sheet.period), batch.length],
    );
    const documentIds = documents.map((row) => databaseId(row.id));
    if (documentIds.length !== batch.length || new Set(documentIds).size !== batch.length) return invalidStored();
    const payload = batch.map((row, index) => {
      const itemId = byIdentity.get(materialIdentity(row.item))?.pop();
      const unitRef = references.get(row.item.unit ?? "");
      if (!itemId || !unitRef || unitRef.value !== row.item.unit) return invalidStored();
      return {
        document_id: documentIds[index], item_id: itemId,
        source_cell_range: `A${row.item.source_row}:JL${row.item.source_row}`,
        source_data: { ...sourceDataFor(row), unit_ref: unitRef }, note: row.remark,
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
    assertMaterialDeletedIds(inserted, documentIds);
  }
}

function verifyImportedRows(
  sheet: StockRemainingMaterialsFfExcelSheet,
  records: readonly StoredRow[],
  references: ReadonlyMap<string, StockUnitReference>,
): void {
  if (records.length !== sheet.rows.length) return invalidStored();
  const byRef = new Map(records.map((entry) => [stockMaterialRowRef(entry.row), entry]));
  for (const row of sheet.rows) {
    const saved = byRef.get(stockMaterialRowRef(row));
    if (!saved || JSON.stringify(saved.row) !== JSON.stringify(row) ||
        JSON.stringify(saved.sourceData.unit_ref) !== JSON.stringify(references.get(row.item.unit ?? ""))) return invalidStored();
  }
}

function previewIssues(states: readonly ReplacementState[], plan: StockUnitPlan, user: AuthenticatedFactoryUser): ImportIssue[] {
  const issues: ImportIssue[] = [];
  for (const state of states) {
    issues.push({ severity: "warning", code: "PERIOD_WILL_BE_REPLACED", sheet_name: state.sheet.source_sheet_name,
      message: `จะแทนที่ ${state.records.length} รายการเดิม (รวมรายการที่เพิ่มเอง) ด้วย ${state.sheet.rows.length} รายการจาก Excel โดยเก็บประวัติเดิมไว้` });
    if (state.blocked) issues.push({ severity: "error", code: "IMPORT_SCOPE_INVALID", sheet_name: state.sheet.source_sheet_name,
      message: "พบข้อมูลเดิมที่มีการอ้างอิงหรือโครงสร้างไม่ถูกต้อง ไม่สามารถแทนที่ได้" });
  }
  const missing = plan.entries.filter((entry) => entry.action === "create");
  for (const entry of missing) issues.push({ severity: "warning", code: "UNIT_WILL_BE_CREATED", message: `จะสร้างหน่วยนับ ${entry.name}` });
  if (missing.length > 0 && !user.roles.includes("factory_admin")) {
    issues.push({ severity: "error", code: "UNIT_CREATE_PERMISSION_REQUIRED", message: "ต้องให้ผู้ดูแลโรงงานยืนยันเพื่อสร้างหน่วยนับใหม่" });
  }
  return issues;
}

async function importMaterials(request: NextRequest, user: AuthenticatedFactoryUser) {
  const input = await readImportRequest(request);
  const bytes = await input.file.arrayBuffer();
  const parsed = await parseStockRemainingMaterialsFfReportWorkbookExcel(bytes);
  const { report_year_be: year, sheets } = parsed;
  if (input.expectedYear !== null && input.expectedYear !== year) {
    return excelError("PERIOD_MISMATCH", "ปีในไฟล์ไม่ตรงกับปีที่ยืนยัน");
  }
  validateImportSheets(year, sheets);
  const sourceUnits = sheets.flatMap((sheet) => sheet.rows.map((row) => row.item.unit));
  const totalRows = sourceUnits.length;
  const fileHash = sha256(new Uint8Array(bytes));
  const parsedHash = sha256(JSON.stringify(parsed));
  const createToken = (states: readonly ReplacementState[], plan: StockUnitPlan) => sha256(JSON.stringify([
    previewVersion, importScope, moduleKey, user.id, year, input.file.name,
    fileHash, parsedHash, plan.fingerprint,
    states.map(({ sheet, fingerprint }) => [sheet.id, groupCode(sheet.period), periodDate(sheet.period), fingerprint]),
  ]));

  if (input.action === "import_preview") {
    const { states, plan } = await withStockWriteTransaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const plan = await readStockUnitPlan(db, moduleKey, sourceUnits);
      const states = await readWorkbookState(db, sheets, false);
      return { states, plan };
    });
    const issues = [...parsed.issues, ...previewIssues(states, plan, user)];
    const errorCount = issues.filter((issue) => issue.severity === "error").length;
    return NextResponse.json({ ok: true, action: "preview", preview: {
      import_scope: importScope, report_year_be: year,
      source: { report_year_be: year, file_name: input.file.name, sheet_names: sheets.map((sheet) => sheet.source_sheet_name) },
      summary: { sheet_count: sheets.length, total_rows: totalRows, valid_rows: totalRows,
        invalid_rows: 0, warning_count: issues.length - errorCount, error_count: errorCount },
      existing_rows: states.reduce((sum, state) => sum + state.records.length, 0),
      sheets: states.map(({ sheet, records }) => ({ ...sheet, sheet_name: sheet.source_sheet_name,
        report_year_be: year, existing_rows: records.length })),
      issues, unit_plan: plan.entries, can_confirm: errorCount === 0,
      preview_token: errorCount === 0 ? createToken(states, plan) : null,
    } }, { headers });
  }

  const result = await withStockWriteTransaction(async (db) => {
    await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    await lockStockUnitMasters(db);
    const states = await readWorkbookState(db, sheets, true);
    const plan = await readStockUnitPlan(db, moduleKey, sourceUnits);
    if (input.token !== createToken(states, plan)) {
      return excelError("PREVIEW_STALE", "ข้อมูลมีการเปลี่ยนแปลง กรุณาตรวจสอบ Excel ใหม่ก่อนยืนยัน");
    }
    if (states.some((state) => state.blocked)) return excelError("IMPORT_SCOPE_INVALID", "พบข้อมูลเดิมที่ไม่สามารถแทนที่ได้");
    // The shared helper enforces module access and admin-only unit creation.
    // Do not perform any writes before both the token and scope checks pass.
    const { references, created } = await confirmStockUnitPlan(db, moduleKey, sourceUnits, plan.fingerprint, user);
    for (const state of states) {
      await cancelImportSnapshots(db, state);
      await insertImportRows(db, state.sheet, input.file.name, references);
      verifyImportedRows(state.sheet, await readMonth(db, state.sheet.period, false), references);
    }
    return { imported: totalRows,
      sheets: states.map(({ sheet, records }) => ({ report_year_be: year, sheet_name: sheet.source_sheet_name,
        imported: sheet.rows.length, replaced: records.length })),
      created_units: created.map(({ id, code, name }) => ({ id, code, name })),
    };
  });
  return NextResponse.json({ ok: true, action: "confirm", import_scope: importScope,
    report_year_be: year, ...result }, { status: 201, headers });
}

/* ---------------- GET: list years and read monthly snapshots ---------------- */

// Only list report years with visible, confirmed FF material snapshots.
// Legacy carryover belongs to report 2569, not calendar year 2568.
// Never derive a report year from the document date alone.
async function listReportYears(db: StockWriteQueries): Promise<number[]> {
  const prefix = `${moduleKey}:`;
  const records = await db.query(
    `SELECT DISTINCT d.source_group_code,
       to_char(d.document_date, 'YYYY-MM-DD') AS document_date,
       l.source_sheet_name
     FROM foliar_fertilizer.m_stock_documents d
     JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
     JOIN foliar_fertilizer.m_stock_items i ON i.id = l.item_id
     WHERE d.document_type = 'SNAPSHOT'
       AND d.status = 'CONFIRMED'
       AND (d.source_group_code = $1
         OR left(d.source_group_code, length($2::text)) = $2::text)
       AND i.item_type = 'PACKAGING'
       AND i.is_active = true
       AND l.owner_kind = 'COMPANY'`,
    [moduleKey, prefix],
  );
  const years = new Set<number>();
  for (const entry of records) {
    const code = text(entry.source_group_code, invalidStored);
    const sheet = text(entry.source_sheet_name, invalidStored);
    let year = STOCK_MATERIAL_FF_LEGACY_REPORT_YEAR_BE;
    if (code !== moduleKey) {
      const qualified = /^(\d{4}):(.+)$/.exec(code.slice(prefix.length));
      if (!code.startsWith(prefix) || !qualified || qualified[2] !== sheet) {
        return invalidStored();
      }
      year = Number(qualified[1]);
    }
    const period = resolveStockMaterialReportPeriod(year, sheet);
    if (
      !period ||
      groupCode(period) !== code ||
      periodDate(period) !== entry.document_date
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
    const period = readQueryPeriod(params);
    const result = await withStockWriteTransaction(async (db) => {
      await db.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      return monthResponse(period, await readMonth(db, period, false));
    });
    return NextResponse.json({ ok: true, ...result }, { headers });
  } catch (error) {
    return errorResponse(error, false);
  }
}

/* ---------------- POST: save changes and hard deletions atomically ---------------- */

export async function POST(request: NextRequest) {
  try {
    assertTrustedAuthRequest(request, maxBodyBytes);
    assertCsrf(request);
    const user = await authorize();
    const importing = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "multipart/form-data";
    if (importing) return await importMaterials(request, user);
    const input = parseSave(await readBody(request));
    const { period, changes, expectedRevision, deleteRefs } = input;

    const result = await withStockWriteTransaction(async (db) => {
      // A concurrent save may finish while waiting for this month's lock.
      await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
      // A client_id may identify a new manual material. Take the global unit
      // lock before the period lock, matching Excel confirm. Do not resolve
      // historical units yet: only truly new rows will need a current master.
      if (changes.some((row) => row.item.client_id !== undefined)) {
        await lockStockUnitMasters(db);
      }
      // Serialize saves for the same report/month, including an empty month.
      await lockPeriod(db, period);
      const records = await readMonth(db, period, true);
      const current = monthResponse(period, records);
      if (current.revision !== expectedRevision)
        return { kind: "stale" } as const;

      const byRef = new Map<StockMaterialRowRef, StoredRow>(
        records.map((entry) => [stockMaterialRowRef(entry.row), entry]),
      );
      const inserts: StockMaterialRow[] = [];
      const updates: { entry: StoredRow; row: StockMaterialRow }[] = [];
      const deletions: StoredRow[] = [];

      // Resolve row references only against locked rows of this report/month.
      for (const ref of deleteRefs) {
        const entry = byRef.get(ref);
        if (!entry) return { kind: "delete_not_found" } as const;
        deletions.push(entry);
      }

      // Validate the entire batch before issuing any DELETE, INSERT or UPDATE.
      for (const row of changes) {
        const existing = byRef.get(stockMaterialRowRef(row));
        if (!existing) {
          // A UI-created row has a UUID and no Excel row. Never create a
          // purported Excel row or match by a possibly duplicated code/name.
          if (row.item.client_id === undefined || row.item.source_row !== 0)
            return invalid();
          if (
            row.item.name !== row.item.name.trim() ||
            [row.item.code, row.item.category, row.item.unit].some(
              (value) =>
                value !== null && (!value.trim() || value !== value.trim()),
            )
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

      // Validate all new units before the first mutation. The helper reuses
      // the transaction-level unit lock already held above. It never creates
      // masters on manual save, even for administrators.
      const unitReferences = inserts.length > 0
        ? await resolveExistingStockUnitReferences(
            db,
            moduleKey,
            inserts.map((row) => row.item.unit),
            user,
          )
        : new Map<string, StockUnitReference>();
      const resolvedInserts = inserts.map((row) => {
        const unitRef = unitReferences.get(row.item.unit ?? "");
        if (!unitRef || unitRef.value !== row.item.unit) return invalidStored();
        return { row, unitRef };
      });

      if (deletions.length > 0) {
        const targets = materialDeleteTargets(deletions);
        if (await hasMaterialDeleteReferences(db, targets)) {
          return { kind: "delete_referenced" } as const;
        }
        await deleteMaterials(db, period, deletions, targets);
      }

      for (const entry of updates)
        await updateMaterial(db, entry.entry, entry.row);
      for (const { row, unitRef } of resolvedInserts) {
        await insertMaterial(db, period, row, unitRef);
      }

      const changed = inserts.length || updates.length || deletions.length;
      const savedRecords = changed ? await readMonth(db, period, false) : records;
      if (resolvedInserts.length > 0) {
        const savedByRef = new Map(
          savedRecords.map((entry) => [stockMaterialRowRef(entry.row), entry]),
        );
        for (const { row, unitRef } of resolvedInserts) {
          const entry = savedByRef.get(stockMaterialRowRef(row));
          if (
            !entry ||
            JSON.stringify(entry.row) !== JSON.stringify(row) ||
            JSON.stringify(entry.sourceData.unit_ref) !== JSON.stringify(unitRef)
          ) {
            return invalidStored();
          }
        }
      }
      const saved = changed ? monthResponse(period, savedRecords) : current;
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
          code: "STOCK_MATERIAL_FF_CHANGED",
          message:
            "ข้อมูลของเดือนนี้มีการเปลี่ยนแปลง กรุณาโหลดข้อมูลล่าสุดก่อนบันทึกอีกครั้ง",
        },
        { status: 409, headers },
      );
    }
    if (
      result.kind === "delete_not_found" ||
      result.kind === "delete_referenced"
    ) {
      return NextResponse.json(
        {
          ok: false,
          code:
            result.kind === "delete_not_found"
              ? "STOCK_MATERIAL_FF_DELETE_NOT_FOUND"
              : "STOCK_MATERIAL_FF_DELETE_REFERENCED",
          message:
            result.kind === "delete_not_found"
              ? "ไม่พบวัสดุที่ต้องการลบในเดือนรายงานนี้ กรุณาโหลดข้อมูลล่าสุด"
              : "วัสดุหรือเอกสารนี้มีข้อมูลอื่นอ้างอิงอยู่ ไม่สามารถลบถาวรได้",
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
