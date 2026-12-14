/** Review contract. The module key is proposed, not a registered permission. */
export const MODULE_KEY = "stock_products_bio";
export const STOCK_SHEET = "สรุปสินค้าสำเร็จรูปคงเหลือ BIO";
export const SO_SHEETS = ["KA", "TY", "IB", "IV", "MAXNIC", "IFK", "K-ONE", "IAM", "IAT", "PN(พรีออนิค)", "MKS", "GREENNAX", "ODM-OLM", "FTW", "SAT", "WM"] as const;
export const ITEM_FIELDS = ["no", "group", "code", "name", "unit"] as const;
export const SUMMARY_FIELDS = ["balance_quantity", "received_in", "received_return", "issued_customer", "issued_promotion", "issued_office_sample", "issued_other", "damaged", "remaining_quantity", "physical_count", "count_difference"] as const;
export const DAILY_FIELDS = ["received_in", "received_return", "issued_customer", "issued_promotion", "issued_office_sample", "issued_other", "damaged"] as const;
export const SO_FIELDS = ["date_raw", "customer_name", "so_number", "product_name", "quantity", "unit", "unit_cost", "cost_amount", "packing_price", "packing_cost", "packing_fee", "packing_fee_cost", "weight_tonnes"] as const;
export const STOCK_LABELS = ["ลำดับ", "BU", "รหัส", "รายละเอียด", "หน่วย", "ยอด", "รับเข้า", "รับคืน", "จ่ายลูกค้า", "ส่งเสริมการขาย", "ออฟฟิศตัวอย่าง", "อื่น ๆ", "ชำรุด", "คงเหลือ", "ตรวจนับ", "ผลต่าง", "หมายเหตุ"] as const;
export const SO_LABELS = ["ว/ด/ป", "ชื่อลูกค้า", "เลขที่ SO", "รายละเอียดรายการ", "จำนวน", "หน่วยนับ", "ต้นทุนสินค้า (บาท/หน่วย)", "ต้นทุนสินค้า", "ราคา Packing", "ต้นทุน Packing", "ค่าบรรจุ", "ต้นทุนค่าบรรจุ", "จำนวนตัน"] as const;
export type SoSheet = typeof SO_SHEETS[number];
// Preserve source text exactly; do not recalculate or interpret dates, zero, or blank.
export type SourceCell = { text: string; formula?: string; error?: string };
export type StockRow = {
  kind: "stock"; origin?: "manual"; source_row: number; source_sheet_name: typeof STOCK_SHEET;
  item: Record<typeof ITEM_FIELDS[number], SourceCell>;
  summary: Record<typeof SUMMARY_FIELDS[number], SourceCell>;
  remark: SourceCell;
  daily: { day: number; values: Record<typeof DAILY_FIELDS[number], SourceCell> }[];
  // Retain gaps R:S, even though they have no approved mapping.
  unmapped: { column: number; cell: SourceCell }[];
};
export type SoRow = {
  kind: "so"; origin?: "manual"; source_row: number; source_sheet_name: SoSheet;
  values: Record<typeof SO_FIELDS[number], SourceCell>;
  unmapped: { column: number; cell: SourceCell }[];
};
export type PreviewRow = StockRow | SoRow;
export type PreviewSheet = { name: string; headers: SourceCell[][]; rows: PreviewRow[] };
export type PreviewWorkbook = { fileName: string; sheets: PreviewSheet[] };
export type StoredDocument = { id: string; document_type: string; document_date: string | null; source_group_code: string; source_sheet_name: string | null; source_data: unknown; note: string | null };
export function isSoSheet(name: string): name is SoSheet { return SO_SHEETS.some(s => s === name); }
export function validPeriod(period: string): boolean { return /^\d{4}-(0[1-9]|1[0-2])$/.test(period) && Number(period.slice(0,4)) >= 1900; }
export function stockGroup(period: string): string { if (!validPeriod(period)) throw new Error("INVALID_PERIOD"); return `${MODULE_KEY}:stock:${period}`; }
export function soGroup(period: string, sheet: SoSheet): string { if (!validPeriod(period) || !isSoSheet(sheet)) throw new Error("INVALID_SCOPE"); return `${MODULE_KEY}:so:${period}:${sheet}`; }
// Real calendar for a period: 28/29/30/31 days (leap years included). The source sheet always has 31 day columns.
export function daysInPeriod(period: string): number { if (!validPeriod(period)) throw new Error("INVALID_PERIOD"); return new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).getUTCDate(); }
const WEEKDAYS = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."] as const;
export function dayLabel(period: string, day: number): string {
  const year = Number(period.slice(0, 4)), month = Number(period.slice(5, 7));
  return `${String(day).padStart(2, "0")}/${period.slice(5, 7)}/${year + 543} (${WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]})`;
}
// Days to show: every real day of the month, plus any impossible day (e.g. 31 in June) that already holds data, so nothing is hidden.
export function visibleDays<T extends { day: number; values: Record<string, { text: string; formula?: string; error?: string }> }>(period: string, daily: readonly T[]): T[] {
  const last = daysInPeriod(period);
  return daily.filter(entry => entry.day <= last || Object.values(entry.values).some(cell => cell.text.trim() !== "" || cell.error !== undefined));
}
export function reportGroups(period: string): string[] { return [stockGroup(period), ...SO_SHEETS.map(s => soGroup(period, s))]; }
export function dailyColumn(day: number, offset: number): number { if (!Number.isInteger(day) || day < 1 || day > 31 || !Number.isInteger(offset) || offset < 0 || offset > 6) throw new Error("INVALID_DAY_COLUMN"); return 20 + (day - 1) * 7 + offset; }
function fields<K extends string>(keys: readonly K[], read: (i: number) => SourceCell): Record<K, SourceCell> { return Object.fromEntries(keys.map((k,i) => [k,read(i)])) as Record<K, SourceCell>; }
export function mapStockRow(source_row: number, cell: (column: number) => SourceCell): StockRow {
  return { kind: "stock", source_row, source_sheet_name: STOCK_SHEET,
    item: fields(ITEM_FIELDS, i => cell(i+1)), summary: fields(SUMMARY_FIELDS, i => cell(i+6)), remark: cell(17),
    daily: Array.from({length:31}, (_,i) => ({day:i+1, values:fields(DAILY_FIELDS,j => cell(dailyColumn(i+1,j)))})),
    unmapped: [18,19].map(column => ({column,cell:cell(column)})) };
}
const SO_COLUMNS = [1,2,3,5,6,7,8,9,10,11,12,13,14] as const;
export function mapSoRow(sheet: SoSheet, source_row: number, cell: (column:number)=>SourceCell): SoRow {
  return {kind:"so", source_row, source_sheet_name:sheet, values:fields(SO_FIELDS,i=>cell(SO_COLUMNS[i])),unmapped:[{column:4,cell:cell(4)}]};
}
export function hasSource(cell: SourceCell): boolean { return cell.text !== "" || cell.formula !== undefined || cell.error !== undefined; }
export function rowIdentity(row: PreviewRow): string { return `${row.source_sheet_name}:${row.source_row}`; }
