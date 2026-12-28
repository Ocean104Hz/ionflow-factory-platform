import { businessFetch } from "@/src/lib/factory-path";
import {
  DAILY_FIELDS, ITEM_FIELDS, SO_FIELDS, SO_SHEETS, STOCK_SHEET, SUMMARY_FIELDS,
  isSoSheet, rowIdentity, soGroup, stockGroup, validPeriod,
  type PreviewRow, type PreviewWorkbook, type SourceCell,
} from "./stock_products_bio_domain.ts";
import { recalcStockRow } from "./stock_products_bio_totals.ts";
import type { MonthRows } from "./stock_products_bio_year.ts";

export type Candidate = { key: string; issue: string | null };
export type ImportPreview = {
  workbook: PreviewWorkbook;
  candidates: Candidate[];
  preview_token: string;
  import_available: boolean;
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function cell(value: unknown): value is SourceCell {
  return record(value) && typeof value.text === "string" &&
    (value.formula === undefined || typeof value.formula === "string") &&
    (value.error === undefined || typeof value.error === "string");
}
function cellRecord<K extends string>(value: unknown, keys: readonly K[]): value is Record<K, SourceCell> {
  return record(value) && keys.every(key => cell(value[key]));
}
function unmapped(value: unknown, columns: readonly number[]): boolean {
  return Array.isArray(value) && value.length === columns.length && value.every((entry: unknown, i: number) =>
    record(entry) && entry.column === columns[i] && cell(entry.cell));
}
export function isBioRow(value: unknown): value is PreviewRow {
  if (!record(value) || typeof value.source_row !== "number" || !Number.isSafeInteger(value.source_row) || value.source_row < 1) return false;
  if (value.source_row > 2000 ? value.origin !== "manual" : value.origin !== undefined) return false;
  if (value.kind === "stock") {
    return value.source_sheet_name === STOCK_SHEET && cellRecord(value.item, ITEM_FIELDS) &&
      cellRecord(value.summary, SUMMARY_FIELDS) && cell(value.remark) && unmapped(value.unmapped, [18, 19]) &&
      Array.isArray(value.daily) && value.daily.length === 31 && value.daily.every((entry: unknown, i: number) =>
        record(entry) && entry.day === i + 1 && cellRecord(entry.values, DAILY_FIELDS));
  }
  return value.kind === "so" && typeof value.source_sheet_name === "string" && isSoSheet(value.source_sheet_name) &&
    cellRecord(value.values, SO_FIELDS) && unmapped(value.unmapped, [4]);
}
function isWorkbook(value: unknown): value is PreviewWorkbook {
  if (!record(value) || typeof value.fileName !== "string" || !Array.isArray(value.sheets)) return false;
  const expected = [STOCK_SHEET, ...SO_SHEETS];
  const names = new Set<string>();
  const keys = new Set<string>();
  if (value.sheets.length !== expected.length) return false;
  for (const entry of value.sheets as unknown[]) {
    if (!record(entry) || typeof entry.name !== "string" || !expected.some(n => n === entry.name) || names.has(entry.name) ||
      !Array.isArray(entry.headers) || !entry.headers.every((r: unknown) => Array.isArray(r) && r.every(cell)) || !Array.isArray(entry.rows)) return false;
    names.add(entry.name);
    for (const row of entry.rows as unknown[]) {
      if (!isBioRow(row) || row.source_sheet_name !== entry.name || keys.has(rowIdentity(row))) return false;
      keys.add(rowIdentity(row));
    }
  }
  return true;
}
export function parseImportPreview(value: unknown): ImportPreview {
  if (!record(value) || value.ok !== true || !isWorkbook(value.workbook) || typeof value.preview_token !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.preview_token) || typeof value.import_available !== "boolean" || !Array.isArray(value.candidates)) throw new Error("BIO_PREVIEW_RESPONSE_INVALID");
  const candidates: Candidate[] = [];
  const keys = new Set(value.workbook.sheets.flatMap(s => s.rows.map(rowIdentity)));
  for (const candidate of value.candidates as unknown[]) {
    if (!record(candidate) || typeof candidate.key !== "string" || !keys.delete(candidate.key) ||
      (candidate.issue !== null && typeof candidate.issue !== "string")) throw new Error("BIO_PREVIEW_RESPONSE_INVALID");
    candidates.push({ key: candidate.key, issue: candidate.issue });
  }
  if (keys.size) throw new Error("BIO_PREVIEW_RESPONSE_INVALID");
  return { workbook: value.workbook, candidates, preview_token: value.preview_token, import_available: value.import_available };
}
export function parseStoredRows(value: unknown, period: string): PreviewRow[] {
  if (!validPeriod(period) || !record(value) || value.ok !== true || !Array.isArray(value.rows)) throw new Error("BIO_READ_RESPONSE_INVALID");
  const seen = new Set<string>();
  return (value.rows as unknown[]).map(entry => {
    if (!record(entry) || !isBioRow(entry.source_data)) throw new Error("BIO_READ_RESPONSE_INVALID");
    const row = entry.source_data;
    const matches = row.kind === "stock" ? entry.document_type === "SNAPSHOT" && entry.source_group_code === stockGroup(period) && entry.document_date === `${period}-01` :
      entry.document_type === "SO" && entry.source_group_code === soGroup(period, row.source_sheet_name) && entry.document_date === null;
    if (!matches || row.source_sheet_name !== entry.source_sheet_name || seen.has(rowIdentity(row))) throw new Error("BIO_READ_RESPONSE_INVALID");
    seen.add(rowIdentity(row));
    // Manually entered rows have no Excel formulas, so คงเหลือ is always derived from the entered amounts.
    return row.kind === "stock" && row.origin === "manual" ? recalcStockRow(row) : row;
  });
}
export function rowCells(row: PreviewRow): SourceCell[] {
  return row.kind === "stock" ? [...ITEM_FIELDS.map(k => row.item[k]), ...SUMMARY_FIELDS.map(k => row.summary[k]), row.remark] : SO_FIELDS.map(k => row.values[k]);
}
// Limit the workspace's import selection without modifying the parsed workbook or API contract.
export function stockPreviewIssues(preview: ImportPreview | null): Map<string, string | null> {
  if (!preview) return new Map();
  const stockKeys = new Set(preview.workbook.sheets.find(sheet => sheet.name === STOCK_SHEET)?.rows
    .filter(row => row.kind === "stock").map(rowIdentity) ?? []);
  return new Map(preview.candidates.filter(candidate => stockKeys.has(candidate.key))
    .map(candidate => [candidate.key, candidate.issue] as const));
}
export function visibleRows(rows: readonly PreviewRow[], sheet: string, search: string, bu: string): PreviewRow[] {
  const query = search.trim().toLowerCase();
  return rows.filter(row => row.source_sheet_name === sheet &&
    (row.kind !== "stock" || bu === "" || row.item.group.text === bu) &&
    (!query || rowCells(row).some(c => c.text.toLowerCase().includes(query))));
}
// Filter the presentation only. Keep the workbook and candidate coverage intact.
export function selectablePreviewRows(rows: readonly PreviewRow[], issues: ReadonlyMap<string, string | null>): PreviewRow[] {
  return rows.filter(row => issues.get(rowIdentity(row)) === null);
}
export function updateSelection(previous: readonly string[], keys: readonly string[], issues: ReadonlyMap<string, string | null>, checked: boolean): string[] {
  const next = new Set(previous);
  for (const key of keys) {
    if (!checked) next.delete(key);
    else if (issues.has(key) && issues.get(key) === null) next.add(key);
  }
  return [...next];
}
export function errorCode(value: unknown, fallback: string): string {
  return record(value) && typeof value.code === "string" && /^[A-Z0-9_]{1,100}$/.test(value.code) ? value.code : fallback;
}
export function parseImportResult(value: unknown, expected: number): number {
  if (!record(value) || value.ok !== true || value.inserted !== expected || typeof value.stock !== "number" || typeof value.so !== "number" ||
      !Number.isSafeInteger(value.stock) || !Number.isSafeInteger(value.so) || value.stock < 0 || value.so < 0 || value.stock + value.so !== expected) throw new Error("BIO_CONFIRM_RESPONSE_INVALID");
  return expected;
}

// Read-only report loader shared by initial load, month selection and manual reload.
export const DRAFT_ENDPOINT = "/api/stock/products-bio/draft";
export async function fetchBioReport(period: string, signal?: AbortSignal): Promise<{ data: PreviewRow[]; revision: string }> {
  if (!validPeriod(period)) throw new Error("INVALID_PERIOD");
  const response = await businessFetch(`${DRAFT_ENDPOINT}?period=${encodeURIComponent(period)}`, { credentials: "same-origin", cache: "no-store", signal });
  const result: unknown = await response.json();
  if (!response.ok) throw new Error(errorCode(result, "BIO_READ_FAILED"));
  const data = parseStoredRows(result, period);
  if (!record(result) || typeof result.revision !== "string" || !/^[a-f0-9]{64}$/.test(result.revision)) throw new Error("BIO_READ_RESPONSE_INVALID");
  return { data, revision: result.revision };
}

// Yearly summary (read-only): item + summary of every stock row, grouped by month that has data.
export async function fetchBioYear(year: string, signal?: AbortSignal): Promise<MonthRows[]> {
  if (!/^\d{4}$/.test(year)) throw new Error("INVALID_PERIOD");
  const response = await businessFetch(`/api/stock/products-bio?year=${encodeURIComponent(year)}`, { credentials: "same-origin", cache: "no-store", signal });
  const result: unknown = await response.json();
  if (!response.ok) throw new Error(errorCode(result, "BIO_READ_FAILED"));
  if (!record(result) || result.ok !== true || !Array.isArray(result.months)) throw new Error("BIO_READ_RESPONSE_INVALID");
  return result.months.map((month: unknown): MonthRows => {
    if (!record(month) || typeof month.period !== "string" || !month.period.startsWith(`${year}-`) || !Array.isArray(month.rows)) throw new Error("BIO_READ_RESPONSE_INVALID");
    const rows = month.rows.map((row: unknown) => {
      if (!record(row) || !cellRecord(row.item, ITEM_FIELDS) || !cellRecord(row.summary, SUMMARY_FIELDS)) throw new Error("BIO_READ_RESPONSE_INVALID");
      return { item: row.item, summary: row.summary };
    });
    return { period: month.period, rows };
  });
}
