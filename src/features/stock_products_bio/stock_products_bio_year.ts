import { DAILY_FIELDS, ITEM_FIELDS, STOCK_SHEET, SUMMARY_FIELDS, mapStockRow, type SourceCell, type StockRow } from "./stock_products_bio_domain.ts";
import { addToStockCell, recalcStockRow } from "./stock_products_bio_totals.ts";

// Yearly summary, read-only. For each product (matched by code) over the months of one year:
//   ยอด = ยอด of the first month that has the product; รับเข้า/รับคืน/จ่าย/ชำรุด = sum of all months;
//   คงเหลือปลายปี = the normal คงเหลือ formula applied to those yearly amounts.
// ตรวจนับ and ผลต่าง are per-count figures, so they stay empty here.
// Only item + summary are needed, so the API can send leaner rows than a full StockRow.
export type YearRow = { item: StockRow["item"]; summary: StockRow["summary"] };
export type MonthRows = { period: string; rows: readonly YearRow[] };
// Columns shown in the yearly views. ตรวจนับ and ผลต่าง are not summed over a period.
export const YEAR_AMOUNT_FIELDS = SUMMARY_FIELDS.filter(key => key !== "physical_count" && key !== "count_difference");
export const YEAR_LABELS: Record<(typeof YEAR_AMOUNT_FIELDS)[number], string> = {
  balance_quantity: "ยอด", received_in: "รับเข้า", received_return: "รับคืน", issued_customer: "จ่ายลูกค้า", issued_promotion: "ส่งเสริมการขาย",
  issued_office_sample: "ออฟฟิศตัวอย่าง", issued_other: "อื่น ๆ", damaged: "ชำรุด", remaining_quantity: "คงเหลือปลายปี",
};
export const THAI_MONTHS_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."] as const;
const SUMMED = SUMMARY_FIELDS.filter(key => key !== "balance_quantity" && key !== "remaining_quantity" && key !== "physical_count" && key !== "count_difference");

function amount(cell: SourceCell): string | null {
  if (cell.error !== undefined) return null;
  const raw = cell.text.trim();
  return raw === "-" ? "" : raw;
}
export function sumCells(cells: readonly SourceCell[]): SourceCell {
  let total: string | null = "0";
  for (const cell of cells) { const value = amount(cell); total = total === null || value === null ? null : addToStockCell({ text: total }, value === "" ? "0" : value); }
  return total === null ? { text: "", error: "ตรวจสอบ" } : { text: total };
}

export function aggregateYear(months: readonly MonthRows[]): StockRow[] {
  const ordered = [...months].sort((a, b) => a.period.localeCompare(b.period));
  const groups = new Map<string, { period: string; row: YearRow }[]>();
  for (const month of ordered) {
    month.rows.forEach((row, rowIndex) => {
      const code = row.item.code.text.trim();
      if (!code && !row.item.name.text.trim()) return;
      // Rows without a code cannot be matched across months, so each stays on its own.
      const key = code || `${month.period}|${rowIndex}`;
      groups.set(key, [...(groups.get(key) ?? []), { period: month.period, row }]);
    });
  }
  const blank = (): SourceCell => ({ text: "" });
  const result: StockRow[] = [];
  let index = 0;
  for (const entries of groups.values()) {
    const last = entries[entries.length - 1].row;
    const base = mapStockRow(7 + Math.min(index++, 1990), blank); // keeps source_row within the imported-row range
    // The same code twice in the first month: both rows are opening stock, so add them (like รับเข้า/จ่าย).
    const opening = sumCells(entries.filter(entry => entry.period === entries[0].period).map(entry => entry.row.summary.balance_quantity));
    const summary = { ...base.summary, balance_quantity: opening };
    for (const key of SUMMED) summary[key] = sumCells(entries.map(entry => entry.row.summary[key]));
    const item = Object.fromEntries(ITEM_FIELDS.map(key => [key, { text: last.item[key].text }])) as StockRow["item"];
    result.push(recalcStockRow({ ...base, source_row: base.source_row, source_sheet_name: STOCK_SHEET, item, summary, daily: base.daily.map(entry => ({ ...entry, values: Object.fromEntries(DAILY_FIELDS.map(key => [key, blank()])) as typeof entry.values })) }));
  }
  return result;
}

export type MonthSummary = { period: string; month: number; count: number; summary: Record<(typeof YEAR_AMOUNT_FIELDS)[number], SourceCell> };
// One entry per calendar month of the year (empty months included, so the table always shows 12 rows).
export function summarizeMonths(year: string, months: readonly MonthRows[]): MonthSummary[] {
  return Array.from({ length: 12 }, (_, index) => {
    const period = `${year}-${String(index + 1).padStart(2, "0")}`;
    const rows = months.find(entry => entry.period === period)?.rows ?? [];
    const summary = Object.fromEntries(YEAR_AMOUNT_FIELDS.map(key => [key, sumCells(rows.map(row => row.summary[key]))])) as MonthSummary["summary"];
    return { period, month: index + 1, count: rows.length, summary };
  });
}
