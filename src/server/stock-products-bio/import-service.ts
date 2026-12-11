/** BIO first-import contract. Pure planning plus injected transactional SQL. */
import { createHash } from "node:crypto";
import { DAILY_FIELDS, ITEM_FIELDS, SUMMARY_FIELDS, SO_FIELDS, STOCK_SHEET, SO_SHEETS, reportGroups, rowIdentity, stockGroup, soGroup, validPeriod, type PreviewWorkbook, type PreviewRow, type SourceCell } from "../../features/stock_products_bio/stock_products_bio_domain.ts";
import { isStockTotalRow } from "../../features/stock_products_bio/stock_products_bio_totals.ts";
import type { StockWriteQueries } from "../../../app/api/stock/_lib/stock-write-database.ts";

export class BioImportError extends Error {
  readonly code: string;
  readonly status: 400 | 409 | 503;
  constructor(code: string, status: 400 | 409 | 503 = 400) { super(code); this.code = code; this.status = status; }
}
const thaiMonths = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const MAX_SELECTED = 2000;

export function verifyPeriod(workbook: PreviewWorkbook, period: string): void {
  if (!validPeriod(period)) throw new BioImportError("INVALID_PERIOD");
  const stock = workbook.sheets.find(s => s.name === STOCK_SHEET);
  const caption = stock?.headers[1]?.[0]?.text.trim() ?? "";
  const match = /^ณ\s*วันที่\s*(\d{1,2})\s+([^\s]+)\s+(\d{4})$/.exec(caption);
  if (!match) throw new BioImportError("BIO_REPORT_PERIOD_UNVERIFIED");
  const month = thaiMonths.indexOf(match[2]) + 1;
  const year = Number(match[3]) - 543;
  const day = Number(match[1]);
  if (month < 1 || year < 1900 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) throw new BioImportError("BIO_REPORT_PERIOD_UNVERIFIED");
  if (`${year}-${String(month).padStart(2, "0")}` !== period) throw new BioImportError("BIO_REPORT_PERIOD_MISMATCH");
}

export function previewFingerprint(workbook: PreviewWorkbook, period: string, userId: string, fileDigest: string): string {
  // Consistency fingerprint, not a credential or authorization token.
  return createHash("sha256").update(JSON.stringify(["bio-first-import-v1", userId, period, fileDigest, workbook])).digest("hex");
}

function cells(row: PreviewRow): SourceCell[] {
  return row.kind === "stock" ? [...ITEM_FIELDS.map(k => row.item[k]), ...SUMMARY_FIELDS.map(k => row.summary[k]), row.remark, ...row.daily.flatMap(d => DAILY_FIELDS.map(k => d.values[k])), ...row.unmapped.map(c => c.cell)] : [...SO_FIELDS.map(k => row.values[k]), ...row.unmapped.map(c => c.cell)];
}
export function rowIssue(row: PreviewRow): string | null {
  if (!Number.isSafeInteger(row.source_row) || row.source_row < (row.kind === "stock" ? 7 : 4)) return "INVALID_SOURCE_ROW";
  if (isStockTotalRow(row)) return "BIO_STOCK_TOTAL_ROW";
  if (row.kind === "stock") {
    // A genuinely blank Excel sequence is allowed only with a name and unit.
    // Do not invent an item number, BU or code; source row identity remains unchanged.
    const no = row.item.no.text.trim();
    const hasIdentity = /^\d+$/.test(no) || (row.origin !== "manual" && no === "" && Boolean(row.item.unit.text.trim()));
    if (!hasIdentity || !row.item.name.text.trim()) return "STOCK_ROW_REVIEW_REQUIRED";
  } else if (!row.values.so_number.text.trim() || !row.values.product_name.text.trim()) return "SO_ROW_REVIEW_REQUIRED";
  if (cells(row).some(c => c.error !== undefined || c.text.includes("\0") || c.formula?.includes("\0"))) return "SOURCE_CELL_REVIEW_REQUIRED";
  return null;
}
export function candidates(workbook: PreviewWorkbook) {
  return workbook.sheets.flatMap(s => s.rows.map(row => ({ key: rowIdentity(row), issue: rowIssue(row) })));
}
export type ImportRow = {
  ordinal: number; document_type: "SNAPSHOT" | "SO"; document_no: string | null; document_date: string | null;
  source_group_code: string; source_sheet_name: string; source_file_name: string; source_cell_range: string;
  source_data: PreviewRow; note: string | null;
};
export function planFirstImport(workbook: PreviewWorkbook, period: string, selected: readonly string[]): ImportRow[] {
  verifyPeriod(workbook, period);
  if (!workbook.fileName || workbook.fileName.length > 255 || workbook.fileName.includes("\0")) throw new BioImportError("INVALID_FILE_NAME");
  if (!selected.length || selected.length > MAX_SELECTED || new Set(selected).size !== selected.length) throw new BioImportError("INVALID_SELECTION");
  const expected = [STOCK_SHEET, ...SO_SHEETS];
  if (workbook.sheets.length !== expected.length || new Set(workbook.sheets.map(s => s.name)).size !== expected.length || expected.some(n => !workbook.sheets.some(s => s.name === n))) throw new BioImportError("INVALID_WORKBOOK_SCOPE");
  const chosen = new Set(selected);
  const seen = new Set<string>();
  const planned: ImportRow[] = [];
  for (const sheet of workbook.sheets) for (const row of sheet.rows) {
    if (row.source_sheet_name !== sheet.name || (row.kind === "stock") !== (sheet.name === STOCK_SHEET)) throw new BioImportError("INVALID_ROW_SCOPE");
    const key = rowIdentity(row);
    if (seen.has(key)) throw new BioImportError("DUPLICATE_SOURCE_ROW");
    seen.add(key);
    if (!chosen.has(key)) continue;
    const issue = rowIssue(row);
    if (issue) throw new BioImportError(issue);
    planned.push({ ordinal: planned.length + 1, document_type: row.kind === "stock" ? "SNAPSHOT" : "SO", document_no: row.kind === "so" ? row.values.so_number.text : null,
      document_date: row.kind === "stock" ? `${period}-01` : null, source_group_code: row.kind === "stock" ? stockGroup(period) : soGroup(period, row.source_sheet_name),
      source_sheet_name: sheet.name, source_file_name: workbook.fileName, source_cell_range: `A${row.source_row}:${row.kind === "stock" ? "IB" : "N"}${row.source_row}`,
      source_data: row, note: row.kind === "stock" ? row.remark.text : null });
  }
  if (planned.length !== selected.length) throw new BioImportError("UNKNOWN_SOURCE_ROW");
  return planned;
}

export async function periodOccupied(db: StockWriteQueries, period: string): Promise<boolean> {
  const rows = await db.query(`SELECT EXISTS (SELECT 1 FROM foliar_fertilizer.m_stock_documents WHERE source_group_code = ANY(string_to_array($1, ','))) AS occupied`, [reportGroups(period).join(",")]);
  if (rows.length !== 1 || typeof rows[0].occupied !== "boolean") throw new BioImportError("BIO_SCOPE_CHECK_FAILED", 503);
  return rows[0].occupied;
}

// One transaction supplied by withStockWriteTransaction. No update/delete/stock movement/master insert.
// Each header is paired with a line by matching all header fields and a rank, never RETURNING order.
const INSERT_BATCH = `WITH input AS MATERIALIZED (
  SELECT * FROM json_to_recordset($1::json) AS x(ordinal integer, document_type text, document_no text, document_date date, source_group_code text, source_sheet_name text, source_file_name text, source_cell_range text, source_data json, note text)
), ranked_input AS (
  SELECT *, row_number() OVER (PARTITION BY document_type, document_no, document_date, source_group_code ORDER BY ordinal) AS rn FROM input
), inserted AS (
  INSERT INTO foliar_fertilizer.m_stock_documents (document_type, document_no, document_date, source_group_code, status)
  SELECT document_type, document_no, document_date, source_group_code, 'CONFIRMED' FROM input
  RETURNING id, document_type, document_no, document_date, source_group_code
), ranked_headers AS (
  SELECT *, row_number() OVER (PARTITION BY document_type, document_no, document_date, source_group_code ORDER BY id) AS rn FROM inserted
)
INSERT INTO foliar_fertilizer.r_stock_document_lines (document_id,line_no,item_id,owner_kind,owner_customer_id,source_sheet_name,source_file_name,source_cell_range,source_data,note)
SELECT h.id,1,NULL,'UNKNOWN',NULL,i.source_sheet_name,i.source_file_name,i.source_cell_range,i.source_data,i.note
FROM ranked_input i JOIN ranked_headers h ON h.document_type=i.document_type AND h.document_no IS NOT DISTINCT FROM i.document_no AND h.document_date IS NOT DISTINCT FROM i.document_date AND h.source_group_code=i.source_group_code AND h.rn=i.rn
RETURNING id::text AS line_id, document_id::text AS document_id`;

export async function saveFirstImport(db: StockWriteQueries, workbook: PreviewWorkbook, period: string, selected: readonly string[]): Promise<{ inserted: number; stock: number; so: number }> {
  const plan = planFirstImport(workbook, period, selected);
  await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
  const target = await db.query("SELECT current_database()='production' AND current_user='foliar_fertilizer_app' AS valid");
  if (target.length !== 1 || target[0].valid !== true) throw new BioImportError("BIO_DB_TARGET_MISMATCH", 503);
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1::text), $2::integer)", ["stock_products_bio", Number(period.replace("-", ""))]);
  if (await periodOccupied(db, period)) throw new BioImportError("BIO_PERIOD_EXISTS_NO_REPLACE", 409);
  for (let offset = 0; offset < plan.length; offset += 50) {
    const batch = plan.slice(offset, offset + 50);
    const saved = await db.query(INSERT_BATCH, [JSON.stringify(batch)]);
    if (saved.length !== batch.length || saved.some(r => typeof r.line_id !== "string" || typeof r.document_id !== "string") || new Set(saved.map(r => r.line_id)).size !== batch.length || new Set(saved.map(r => r.document_id)).size !== batch.length) throw new BioImportError("BIO_INSERT_COUNT_MISMATCH", 503);
  }
  const stock = plan.filter(r => r.document_type === "SNAPSHOT").length;
  return { inserted: plan.length, stock, so: plan.length - stock };
}
