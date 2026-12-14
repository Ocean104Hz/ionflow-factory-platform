import {
  DAILY_FIELDS, ITEM_FIELDS, SO_FIELDS, SUMMARY_FIELDS, STOCK_SHEET,
  isSoSheet, mapSoRow, mapStockRow, rowIdentity, type PreviewRow, type SourceCell,
} from "./stock_products_bio_domain.ts";
import { isBioRow } from "./stock_products_bio_client.ts";

// Imported Excel rows are limited to 2000. Larger numbers are internal row keys
// for manually created entries, NOT Excel row numbers or business document numbers.
export const MANUAL_ROW_START = 2001;
export type DraftChanges = { upsert: PreviewRow[]; remove: string[] };
export function newDraftRow(sheet: string, rows: readonly PreviewRow[]): PreviewRow {
  const sourceRow = Math.max(MANUAL_ROW_START - 1, ...rows.filter(r => r.source_sheet_name === sheet).map(r => r.source_row)) + 1;
  if (!Number.isSafeInteger(sourceRow)) throw new Error("BIO_MANUAL_ROW_LIMIT");
  const blank = (): SourceCell => ({ text: "" });
  if (sheet === STOCK_SHEET) {
    // ลำดับ runs automatically: next number after the highest numeric ลำดับ in the sheet.
    const lastNo = rows.reduce((max, r) => r.kind === "stock" && /^\d+$/.test(r.item.no.text.trim()) ? Math.max(max, Number(r.item.no.text.trim())) : max, 0);
    const row = mapStockRow(sourceRow, blank);
    return { ...row, item: { ...row.item, no: { text: String(lastNo + 1) } }, origin: "manual" };
  }
  if (isSoSheet(sheet)) return { ...mapSoRow(sheet, sourceRow, blank), origin: "manual" };
  throw new Error("BIO_INVALID_DRAFT");
}
export function editCell(previous: SourceCell, text: string): SourceCell {
  return text === previous.text ? previous : { text };
}
export function rowLabel(row: PreviewRow): string { return row.kind === "stock" ? row.item.name.text : row.values.product_name.text; }
function exactFields(value: object, keys: readonly string[]): boolean { return Object.keys(value).length === keys.length && Object.keys(value).every(k => keys.includes(k)); }
export function draftCells(value: PreviewRow): SourceCell[] {
  return value.kind === "stock" ? [
    ...ITEM_FIELDS.map(k => value.item[k]), ...SUMMARY_FIELDS.map(k => value.summary[k]), value.remark,
    ...value.daily.flatMap(d => DAILY_FIELDS.map(k => d.values[k])), ...value.unmapped.map(c => c.cell),
  ] : [...SO_FIELDS.map(k => value.values[k]), ...value.unmapped.map(c => c.cell)];
}
export function validDraftRow(value: unknown): value is PreviewRow {
  if (!isBioRow(value) || value.source_row < (value.kind === "stock" ? 7 : 4)) return false;
  if (value.source_row >= MANUAL_ROW_START ? value.origin !== "manual" : value.origin !== undefined) return false;
  if (value.kind === "stock" ? !exactFields(value.item, ITEM_FIELDS) || !exactFields(value.summary, SUMMARY_FIELDS) || value.daily.some(entry => !exactFields(entry, ["day", "values"]) || !exactFields(entry.values, DAILY_FIELDS)) : !exactFields(value.values, SO_FIELDS)) return false;
  if (value.unmapped.some(entry => !exactFields(entry, ["column", "cell"]))) return false;
  const all = draftCells(value);
  const fields = value.kind === "stock" ? ["kind", "source_row", "source_sheet_name", "item", "summary", "remark", "daily", "unmapped"] : ["kind", "source_row", "source_sheet_name", "values", "unmapped"];
  if (value.origin === "manual") fields.push("origin");
  if (Object.keys(value).some(k => !fields.includes(k))) return false;
  return all.every(c => Object.keys(c).every(k => ["text", "formula", "error"].includes(k)) &&
    c.text.length <= 32767 && !c.text.includes("\0") &&
    (c.formula === undefined || (value.origin !== "manual" && c.formula.length <= 32767 && !c.formula.includes("\0"))) && c.error === undefined) &&
    (value.kind === "stock"
      ? Boolean(value.item.name.text.trim()) && (
          /^\d+$/.test(value.item.no.text.trim()) ||
          (value.origin !== "manual" && value.item.no.text.trim() === "" && Boolean(value.item.unit.text.trim()))
        )
      : Boolean(value.values.so_number.text.trim() && value.values.product_name.text.trim()));
}
export function buildDraftChanges(baseline: readonly PreviewRow[], draft: readonly PreviewRow[]): DraftChanges {
  const before = new Map(baseline.map(r => [rowIdentity(r), r]));
  const after = new Map(draft.map(r => [rowIdentity(r), r]));
  if (before.size !== baseline.length || after.size !== draft.length) throw new Error("BIO_INVALID_DRAFT");
  return { upsert: draft.filter(r => JSON.stringify(before.get(rowIdentity(r))) !== JSON.stringify(r)), remove: baseline.filter(r => !after.has(rowIdentity(r))).map(rowIdentity) };
}
export function putDraftRow(rows: readonly PreviewRow[], row: PreviewRow): PreviewRow[] {
  if (!validDraftRow(row)) throw new Error("BIO_INVALID_DRAFT_ROW");
  const key = rowIdentity(row);
  return rows.some(r => rowIdentity(r) === key) ? rows.map(r => rowIdentity(r) === key ? row : r) : [...rows, row];
}
